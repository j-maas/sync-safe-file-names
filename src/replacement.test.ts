import { describe, expect, test } from "@jest/globals";
import { LiteralReplacement, RegexReplacement } from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";
import { expectFailure, unwrapSuccess } from "./utils/result-test";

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

	test.each(["\\", "]", "^", "-", "[", "a-z", "^]"])(
		"matches the special character(s) %s literally",
		(characters) => {
			const replacement = LiteralReplacement.from(
				NonEmptyString.fromStringOrThrow(characters),
				"_",
			);
			const input = `b${characters}c`;
			const expected = [...input]
				.map((c) => (characters.includes(c) ? "_" : c))
				.join("");
			expect(replacement.replace(input)).toBe(expected);
			// Characters that were not given must stay.
			expect(replacement.replace("bcd")).toBe("bcd");
		},
	);
});

describe("RegexReplacement", () => {
	test("replaces matching characters with replacement", () => {
		const result = RegexReplacement.from("[acd]", "-");
		const replacement = unwrapSuccess(result);
		const input = "abcdef";
		const replaced = replacement.replace(input);
		expect(replaced).toBe("-b--ef");
	});

	test("leaves not matching string intact", () => {
		const result = RegexReplacement.from("[abc]", "-");
		const replacement = unwrapSuccess(result);
		const input = "def";
		const replaced = replacement.replace(input);
		expect(replaced).toBe("def");
	});

	test("replaces matching characters with multi-character replacement", () => {
		const result = RegexReplacement.from("[acd]", "()");
		const replacement = unwrapSuccess(result);
		const input = "abcdef";
		const replaced = replacement.replace(input);
		expect(replaced).toBe("()b()()ef");
	});

	test("negative character classes work", () => {
		const result = RegexReplacement.from("[^acd]", "-");
		const replacement = unwrapSuccess(result);
		const input = "abcdef";
		const replaced = replacement.replace(input);
		expect(replaced).toBe("a-cd--");
	});

	test("fails on empty regexp", () => {
		const result = RegexReplacement.from("", "-");
		expectFailure(result);
	});

	test("fails on invalid regexp", () => {
		const result = RegexReplacement.from("[abc", "-");
		expectFailure(result);
	});

	test("replaces all occurences of matching characters", () => {
		const result = RegexReplacement.from("[acd]", "-");
		const replacement = unwrapSuccess(result);
		const input = "abcdefabcdef";
		const replaced = replacement.replace(input);
		expect(replaced).toBe("-b--ef-b--ef");
	});
});
