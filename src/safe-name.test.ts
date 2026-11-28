import { describe, expect, test } from "@jest/globals";
import {
	getNewAliases,
	getNewOriginalNameValue,
	validatePropertyName,
	getSafeFilename,
	normalize,
	SafeNameSettings,
} from "./safe-name";
import { failure, success } from "./utils/result";
import {
	defaultMaxNameLength,
	recommendedReplacements as recommendedReplacementDefinitions,
} from "./settings";
import {
	LiteralReplacement,
	RegexReplacement,
	Replacement,
} from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

const recommendedReplacements = recommendedReplacementDefinitions.map(
	(definition) =>
		LiteralReplacement.from(definition.characters, definition.replacement),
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

	test("truncates the result of a cascading replacement bomb", () => {
		const doubling = Array.from({ length: 40 }, () => regex("a", "aa"));
		expect(normalize("a", doubling, defaultSettings)).toStrictEqual(
			success("a".repeat(defaultMaxNameLength)),
		);
	});

	describe("truncating to the maximum length", () => {
		const settings = {
			...defaultSettings,
			maxNameLength: 5,
		};

		test("uses the default limit of 255 characters", () => {
			const long = "a".repeat(300);
			expect(normalize(long, [], defaultSettings)).toStrictEqual(
				success("a".repeat(255)),
			);
			expect(
				getSafeFilename(
					{ basename: long, extension: "md" },
					[],
					defaultSettings,
				),
			).toStrictEqual(success("a".repeat(252) + ".md"));
		});

		test("keeps names within the limit", () => {
			expect(normalize("abcde", [], settings)).toStrictEqual(
				success("abcde"),
			);
		});

		test("truncates longer names", () => {
			expect(normalize("abcdefgh", [], settings)).toStrictEqual(
				success("abcde"),
			);
		});

		test("keeps the file extension and counts it towards the limit", () => {
			expect(
				getSafeFilename(
					{ basename: "abcdefgh", extension: "md" },
					[],
					settings,
				),
			).toStrictEqual(success("ab.md"));
			expect(
				getSafeFilename(
					{ basename: "ab", extension: "md" },
					[],
					settings,
				),
			).toStrictEqual(success("ab.md"));
		});

		test("truncates after replacements", () => {
			expect(
				normalize("abcdefgh", [regex("a", "xyz")], settings),
			).toStrictEqual(success("xyzbc"));
		});

		test("trims whitespace left at the end by truncating", () => {
			expect(normalize("abc  defgh", [], settings)).toStrictEqual(
				success("abc"),
			);
		});

		test("does not split a surrogate pair", () => {
			expect(normalize("abcd😀efg", [], settings)).toStrictEqual(
				success("abcd"),
			);
		});

		test("fails when the extension alone exceeds the limit", () => {
			expect(
				getSafeFilename(
					{ basename: "a", extension: "markdown" },
					[],
					settings,
				),
			).toStrictEqual(
				failure({ code: "too-long", data: { maxLength: 5 } }),
			);
		});

		test("rejects names that are empty after truncating", () => {
			expect(
				normalize("   abcdef", [], {
					...settings,
					trimWhitespace: false,
					maxNameLength: 3,
				}),
			).toStrictEqual(
				failure({ code: "empty", data: { attempted: "   " } }),
			);
		});

		test("truncates a name that a replacement made longer", () => {
			expect(
				normalize("abcde", [regex("a", "xy")], settings),
			).toStrictEqual(success("xybcd"));
		});

		test("truncates a cascading replacement bomb", () => {
			const doubling = Array.from({ length: 40 }, () => regex("a", "aa"));
			expect(normalize("a", doubling, settings)).toStrictEqual(
				success("aaaaa"),
			);
		});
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

describe("getNewOriginalNameValue", () => {
	test("list format adds to existing entries", () => {
		const result = getNewOriginalNameValue(["a"], "b", "list");
		expect(result).toStrictEqual(success(["a", "b"]));
	});

	test("list format aborts when the value is not a list", () => {
		const result = getNewOriginalNameValue("text", "b", "list");
		expect(result.success).toBe(false);
	});

	test("text format sets the value when missing", () => {
		const result = getNewOriginalNameValue(undefined, "b", "text");
		expect(result).toStrictEqual(success("b"));
	});

	test("text format overwrites an existing text", () => {
		const result = getNewOriginalNameValue("old title", "b", "text");
		expect(result).toStrictEqual(success("b"));
	});

	test("text format overwrites an existing list", () => {
		const result = getNewOriginalNameValue(["a"], "b", "text");
		expect(result).toStrictEqual(success("b"));
	});
});

describe("validatePropertyName", () => {
	test("accepts a normal name", () => {
		expect(validatePropertyName("title")).toBeUndefined();
	});

	test("rejects empty and whitespace-only names", () => {
		expect(validatePropertyName("")).toBeDefined();
		expect(validatePropertyName("   ")).toBeDefined();
	});
});
