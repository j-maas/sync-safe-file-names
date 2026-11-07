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
		const regex = new RegExp(`[${characters.unpack()}]`, "g");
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
}

export type CreationError = {
	code: "invalid-regex";
	data: { regex: string; error: string };
};
