import * as z from "zod";
import { nonEmptyCodec, NonEmptyString } from "./utils/nonEmptyString";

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

	static deserialize(
		serialized: LiteralReplacementSerialized,
	): LiteralReplacement {
		return LiteralReplacement.from(
			serialized.characters,
			serialized.replacement,
		);
	}

	replace(input: string): string {
		return input.replace(this.regex, this.replacement);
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
