import { describe, expect, test } from "@jest/globals";
import { LiteralReplacement } from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

describe("Replacement", () => {
	describe("LiteralReplacement", () => {
		test("replaces characters with replacement", () => {
			const replacement = LiteralReplacement.from(
				NonEmptyString.fromStringOrThrow("acd"),
				"-",
			);
			const input = "abcdef";
			const replaced = replacement.replace(input);
			expect(replaced).toBe("-b--ef");
		});

		test("replaces characters with multi-character replacement", () => {
			const replacement = LiteralReplacement.from(
				NonEmptyString.fromStringOrThrow("acd"),
				"()",
			);
			const input = "abcdef";
			const replaced = replacement.replace(input);
			expect(replaced).toBe("()b()()ef");
		});
	});
});
