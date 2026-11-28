import { describe, expect, test } from "@jest/globals";
import {
	getNewAliases,
	getSafeFilename,
	normalize,
	SafeNameSettings,
} from "./safe-name";
import { failure, success } from "./utils/result";
import { recommendedReplacementSettings } from "./settings";
import { LiteralReplacement, Replacement } from "./replacement";
import { NonEmptyString } from "./utils/nonEmptyString";

const recommendedReplacements = recommendedReplacementSettings.map((setting) =>
	LiteralReplacement.deserialize(setting.replacement.replacement),
);

const defaultSettings: SafeNameSettings = {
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
		expect(result).toBe(input);
	});

	test("replaces unsafe characters", () => {
		const input = "This is not valid?.md";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toBe("This is not valid-.md");
	});

	test("sanitizes file name without file extension", () => {
		const input = "This has no file extension?";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toBe("This has no file extension-");
	});

	test("trims outer whitespace", () => {
		const input = " There is whitespace.md";
		const result = normalize(
			input,
			recommendedReplacements,
			defaultSettings,
		);
		expect(result).toBe("There is whitespace.md");
	});

	describe("lowercase", () => {
		test("lowercases ASCII uppercase when forceLowercase is true", () => {
			const input = "My File Name";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toBe("my file name");
		});

		test("lowercases before replacing, so allowed lowercase letters survive", () => {
			const allowLowercaseUmlaut: Replacement = {
				replace: (input) => input.replace(/[^a-zä ]/g, "-"),
			};
			const result = normalize("Ärger", [allowLowercaseUmlaut], {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toBe("ärger");
		});

		test("preserves case when forceLowercase is omitted", () => {
			const input = "My File Name";
			const result = normalize(
				input,
				recommendedReplacements,
				defaultSettings,
			);
			expect(result).toBe("My File Name");
		});

		test("forceLowercase still trims and replaces unsafe characters", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toBe("bad-name");
		});

		test("whitespace trimming can be deactivated", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				trimWhitespace: false,
			});
			expect(result).toBe(" Bad-Name ");
		});

		test("whitespace trimming can be deactivated while lowercasing", () => {
			const input = " Bad?Name ";
			const result = normalize(input, recommendedReplacements, {
				...defaultSettings,
				forceLowercase: true,
				trimWhitespace: false,
			});
			expect(result).toBe(" bad-name ");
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
			expect(result).toBe("as-f.md");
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
			expect(result).toBe("as-f");
		});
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
