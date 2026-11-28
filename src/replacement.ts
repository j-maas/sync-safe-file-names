import * as z from "zod";
import { nonEmptyCodec, NonEmptyString } from "./utils/nonEmptyString";
import { failure, Result, success } from "./utils/result";

export interface Replacement {
	replace(input: string): string;
}

export class LiteralReplacement implements Replacement {
	private constructor(
		private regex: RegExp,
		private characters: NonEmptyString,
		private replacement: string,
	) {}

	static from(
		characters: NonEmptyString,
		replacement: string,
	): LiteralReplacement {
		// Inside a character class, these characters have a special meaning. Escape them so that every given character is matched literally.
		const escaped = characters.unpack().replace(/[\\\]^-]/g, "\\$&");
		const regex = new RegExp(`[${escaped}]`, "g");
		return new LiteralReplacement(regex, characters, replacement);
	}

	replace(input: string): string {
		return input.replace(this.regex, this.replacement);
	}

	static deserialize(
		serialized: LiteralReplacementSerialized,
	): LiteralReplacement {
		return LiteralReplacement.from(
			serialized.characters,
			serialized.replacement,
		);
	}

	serialize(): LiteralReplacementSerialized {
		return {
			characters: this.characters,
			replacement: this.replacement,
		};
	}
}

export const LiteralReplacementSerialized = z.compile(
	z.object({
		characters: nonEmptyCodec,
		replacement: z.string(),
	}),
);

export type LiteralReplacementSerialized = z.infer<
	typeof LiteralReplacementSerialized
>;

export class RegexReplacement implements Replacement {
	private constructor(
		private regex: RegExp,
		private replacement: string,
	) {}

	static from(
		regex: string,
		replacement: string,
	): Result<RegexReplacement, CreationError> {
		try {
			if (regex.length === 0) {
				return failure({ code: "empty-regex" });
			}

			const r = new RegExp(regex, "g");
			const repl = new RegexReplacement(r, replacement);
			return success(repl);
		} catch (error) {
			return failure({
				code: "invalid-regex",
				data: {
					regex,
					error: (error as SyntaxError).message,
				},
			});
		}
	}

	replace(input: string): string {
		return input.replaceAll(this.regex, this.replacement);
	}

	serialize(): RegexReplacementSerialized {
		return {
			regex: this.regex.source,
			replacement: this.replacement,
		};
	}

	static deserialize(
		raw: RegexReplacementSerialized,
	): Result<RegexReplacement, CreationError> {
		return RegexReplacement.from(raw.regex, raw.replacement);
	}
}

export type CreationError =
	| {
			code: "invalid-regex";
			data: { regex: string; error: string };
	  }
	| {
			code: "empty-regex";
	  };

export const RegexReplacementSerialized = z.compile(
	z.object({
		regex: z.string(),
		replacement: z.string(),
	}),
);

export type RegexReplacementSerialized = z.infer<
	typeof RegexReplacementSerialized
>;

export const LiteralReplacementKindSerialized = z.object({
	kind: z.literal("literal"),
	replacement: LiteralReplacementSerialized,
});

export type LiteralReplacementKindSerialized = z.infer<
	typeof LiteralReplacementKindSerialized
>;

export const ReplacementSerialized = z.compile(
	z.discriminatedUnion("kind", [
		LiteralReplacementKindSerialized,
		z.object({
			kind: z.literal("regex"),
			replacement: RegexReplacementSerialized,
		}),
	]),
);

export type ReplacementSerialized = z.infer<typeof ReplacementSerialized>;
