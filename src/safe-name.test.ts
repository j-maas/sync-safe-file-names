import { describe, expect, test } from "@jest/globals";
import { getNewAliases, getSafeName, SafeNameSettings } from "./safe-name";
import { failure, success } from "./utils/result";

const defaultSettings: SafeNameSettings = {
	additionalCharacters: "",
	forceLowercase: false,
	trimWhitespace: true,
};

describe("getSafeName", () => {
	test("returns safe name unchanged", () => {
		const input = "This is a valid filename.md";
		const result = getSafeName(input, defaultSettings);
		expect(result).toBe(input);
	});

	test("replaces unsafe characters", () => {
		const input = "This is not valid?.md";
		const result = getSafeName(input, defaultSettings);
		expect(result).toBe("This is not valid-.md");
	});

	test("sanitizes file name without file extension", () => {
		const input = "This has no file extension?";
		const result = getSafeName(input, defaultSettings);
		expect(result).toBe("This has no file extension-");
	});

	test("trims outer whitespace", () => {
		const input = " There is whitespace.md";
		const result = getSafeName(input, defaultSettings);
		expect(result).toBe("There is whitespace.md");
	});

	test("allows additional characters", () => {
		const input = "Fancy (exotic) Ž?.md";
		const result = getSafeName(input, {
			...defaultSettings,
			additionalCharacters: "(Ž",
		});
		expect(result).toBe("Fancy (exotic- Ž-.md");
	});

	describe("lowercase", () => {
		test("lowercases ASCII uppercase when forceLowercase is true", () => {
			const input = "My File Name";
			const result = getSafeName(input, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toBe("my file name");
		});

		test("lowercases non-ASCII letters that are in additionalCharacters", () => {
			const input = "Ärger";
			const result = getSafeName(input, {
				...defaultSettings,
				additionalCharacters: "ä",
				forceLowercase: true,
			});
			expect(result).toBe("ärger");
		});

		test("preserves case when forceLowercase is omitted", () => {
			const input = "My File Name";
			const result = getSafeName(input, defaultSettings);
			expect(result).toBe("My File Name");
		});

		test("forceLowercase still trims and replaces unsafe characters", () => {
			const input = " Bad?Name ";
			const result = getSafeName(input, {
				...defaultSettings,
				forceLowercase: true,
			});
			expect(result).toBe("bad-name");
		});

		test("whitespace trimming can be deactivated", () => {
			const input = " Bad?Name ";
			const result = getSafeName(input, {
				...defaultSettings,
				trimWhitespace: false,
			});
			expect(result).toBe(" Bad-Name ");
		});

		test("whitespace trimming can be deactivated while lowercasing", () => {
			const input = " Bad?Name ";
			const result = getSafeName(input, {
				...defaultSettings,
				forceLowercase: true,
				trimWhitespace: false,
			});
			expect(result).toBe(" bad-name ");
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
