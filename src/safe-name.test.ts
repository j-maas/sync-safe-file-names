import { describe, expect, test } from "@jest/globals";
import {
	getNewAliases,
	getSafeFilename,
	defaultMaxNameLength,
	normalize,
	SafeNameSettings,
} from "./safe-name";
import { failure, success } from "./utils/result";
import { recommendedReplacementSettings } from "./settings";
import {
	LiteralReplacement,
	RegexReplacement,
	Replacement,
} from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

const recommendedReplacements = recommendedReplacementSettings.map((setting) =>
	LiteralReplacement.deserialize(setting.replacement.replacement),
);

const defaultSettings: SafeNameSettings = {
	maxNameLength: defaultMaxNameLength,
	forceLowercase: false,
	trimWhitespace: true,
};

describe("normalize()", () => {
	test("returns safe name unchanged", () => {
		const input = "This is a valid filename.md";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toStrictEqual(success(input));
	});

	test("replaces unsafe characters", () => {
		const input = "This is not valid?.md";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toStrictEqual(success("This is not valid-.md"));
	});

	test("sanitizes file name without file extension", () => {
		const input = "This has no file extension?";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toStrictEqual(success("This has no file extension-"));
	});

	test("trims outer whitespace", () => {
		const input = " There is whitespace.md";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toStrictEqual(success("There is whitespace.md"));
	});

	describe("lowercase", () => {
		test("lowercases ASCII uppercase when forceLowercase is true", () => {
			const input = "My File Name";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toStrictEqual(success("my file name"));
		});

		test("lowercases before replacing, so allowed lowercase letters survive", () => {
			const allowLowercaseUmlaut: Replacement = {
				replace: (input) => input.replace(/[^a-zä ]/g, "-"),
			};
			const result = normalize("Ärger", [allowLowercaseUmlaut], {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toStrictEqual(success("ärger"));
		});

		test("preserves case when forceLowercase is omitted", () => {
			const input = "My File Name";
			const result = normalize(
				input,
				recommendedReplacements,
				defaultSettings,
			);
			expect(result).toStrictEqual(success("My File Name"));
		});

		test("forceLowercase still trims and replaces unsafe characters", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toStrictEqual(success("bad-name"));
		});

		test("whitespace trimming can be deactivated", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				trimWhitespace: false,
			});
			expect(result).toStrictEqual(success(" Bad-Name "));
		});

		test("whitespace trimming can be deactivated while lowercasing", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
				trimWhitespace: false,
			});
			expect(result).toStrictEqual(success(" bad-name "));
		});
	});

	describe("getSafeFilename()", () => {
		test("does not rename file extension", () => {
			const result = getSafeFilename(
				{ basename: "asdf", extension: "md" },
				[
					LiteralReplacement.from(
						NonEmptyString.fromStringOrThrow("d"),
						"-",
					),
				],
				{
					...defaultSettings,
				},
			);
			expect(result).toStrictEqual(success("as-f.md"));
		});

		test("works without file extension", () => {
			const result = getSafeFilename(
				{ basename: "asdf", extension: "" },
				[
					LiteralReplacement.from(
						NonEmptyString.fromStringOrThrow("d"),
						"-",
					),
				],
				{
					...defaultSettings,
				},
			);
			expect(result).toStrictEqual(success("as-f"));
		});
	});
});

describe("normalize() safeguards", () => {
	const regex = (r: string, repl: string) => {
		const result = RegexReplacement.from(r, repl);
		if (!result.success) throw new Error("invalid test regex");
		return result.data;
	};

	test("aborts a cascading replacement bomb", () => {
		const doubling = Array.from({ length: 40 }, () => regex("a", "aa"));
		expect(normalize("a", doubling, defaultSettings)).toStrictEqual(
			failure({
				code: "too-long",
				data: { maxLength: defaultMaxNameLength },
			}),
		);
	});

	test("uses the configured maximum length", () => {
		const settings = { ...defaultSettings, maxNameLength: 5 };
		expect(normalize("abcde", [], settings)).toStrictEqual(
			success("abcde"),
		);
		expect(normalize("abcdef", [], settings)).toStrictEqual(
			failure({ code: "too-long", data: { maxLength: 5 } }),
		);
	});

	test("counts the file extension towards the maximum length", () => {
		const settings = { ...defaultSettings, maxNameLength: 5 };
		expect(
			getSafeFilename({ basename: "ab", extension: "md" }, [], settings),
		).toStrictEqual(success("ab.md"));
		expect(
			getSafeFilename({ basename: "abc", extension: "md" }, [], settings),
		).toStrictEqual(failure({ code: "too-long", data: { maxLength: 5 } }));
	});

	test("rejects names that become empty", () => {
		expect(
			normalize("abc", [regex("[a-z]", "")], defaultSettings),
		).toStrictEqual(failure({ code: "empty", data: { attempted: "" } }));
	});

	test("rejects names made only of dots as a separate error", () => {
		expect(
			normalize("a.b", [regex("[ab]", "")], defaultSettings),
		).toStrictEqual(
			failure({ code: "only-dots", data: { attempted: "." } }),
		);
	});

	test("rejects a basename that collapses to empty with an extension", () => {
		const result = getSafeFilename(
			{ basename: "abc", extension: "md" },
			[regex("[a-z]", "")],
			defaultSettings,
		);
		expect(result).toStrictEqual(
			failure({
				code: "empty",
				data: { attempted: ".md" },
			}),
		);
	});

	test("rejects path separators produced by replacements", () => {
		expect(
			normalize("x", [regex("x", "../../etc")], defaultSettings),
		).toStrictEqual(
			failure({
				code: "path-separator",
				data: { attempted: "../../etc" },
			}),
		);
		expect(
			normalize("x", [regex("x", "a\\b")], defaultSettings),
		).toStrictEqual(
			failure({
				code: "path-separator",
				data: { attempted: "a\\b" },
			}),
		);
	});
});

describe("insertAliasInFrontmatter", () => {
	test("adds new alias to existing aliases", () => {
		const newAlias = "insertMe";
		const existingAliases = ["existingAlias"];
		const result = getNewAliases(existingAliases, newAlias);

		expect(result).toStrictEqual(success(["existingAlias", newAlias]));
	});

	test("does not add alias redundantly if already present", () => {
		const newAlias = "alreadyExists";
		const existingAliases = ["alreadyExists"];
		const result = getNewAliases(existingAliases, newAlias);

		expect(result).toStrictEqual(success(["alreadyExists"]));
	});

	test("does not mutate the original array", () => {
		const newAlias = "insertMe";
		const existingAliases = ["existingAlias"];
		getNewAliases(existingAliases, newAlias);

		expect(existingAliases).toStrictEqual(["existingAlias"]);
	});

	test("when aliases is missing, it creates an array with new alias", () => {
		const newAlias = "insertMe";
		const existingAliases = undefined;
		const result = getNewAliases(existingAliases, newAlias);

		expect(result).toStrictEqual(success([newAlias]));
	});

	test("when aliases is null, it creates an array with new alias", () => {
		const newAlias = "insertMe";
		const existingAliases = null;
		const result = getNewAliases(existingAliases, newAlias);

		expect(result).toStrictEqual(success([newAlias]));
	});

	test("aborts when aliases is not an array", () => {
		const newAlias = "insertMe";
		const existingAliases = "just a string, not an array";
		const result = getNewAliases(existingAliases, newAlias);

		expect(result).toStrictEqual(
			failure({
				code: "not-array",
				data: {
					type: "string",
					content: '"just a string, not an array"',
				},
			}),
		);
	});
});
