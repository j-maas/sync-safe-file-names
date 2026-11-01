import { describe, expect, test } from "@jest/globals";
import { LiteralReplacement } from "./replacement";

describe("Replacement", () => {
	describe("LiteralReplacement", () => {
		test("replaces characters with replacement", () => {
			const replacement = LiteralReplacement.from("acd", "-");
			const input = "abcdef";
			const replaced = replacement.replace(input);
			expect(replaced).toBe("-b--ef");
		});

		test("replaces characters with multi-character replacement", () => {
			const replacement = LiteralReplacement.from("acd", "()");
			const input = "abcdef";
			const replaced = replacement.replace(input);
			expect(replaced).toBe("()b()()ef");
		});
	});
});
