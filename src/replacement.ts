import * as z from "zod";

export interface Replacement {
	replace(input: string): string;
}

export class LiteralReplacement implements Replacement {
	private constructor(
		private regex: RegExp,
		private characters: string,
		private replacement: string,
	) {}

	static from(characters: string, replacement: string): LiteralReplacement {
		const regex = new RegExp(`[${characters}]`, "g");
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
		characters: z.string(),
		replacement: z.string(),
	}),
);

export type LiteralReplacementSerialized = z.infer<
	typeof LiteralReplacementSerialized
>;
