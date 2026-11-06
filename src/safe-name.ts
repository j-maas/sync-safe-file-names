import { Replacement } from "./replacement";
import { failure, Result, success } from "./utils/result";

export const baseCharacters = "-a-zA-Z0-9._ ";

export type SafeNameSettings = {
	forceLowercase: boolean;
	trimWhitespace: boolean;
};

export function getSafeFilename(
	file: { basename: string; extension: string },
	replacements: Replacement[],
	settings: SafeNameSettings,
) {
	let safeName = normalize(file.basename, replacements, settings);
	if (file.extension !== "") {
		safeName = safeName + "." + file.extension;
	}
	return safeName;
}

export const getSafeFoldername = normalize;

export function normalize(
	rawFileName: string,
	replacements: Replacement[],
	settings: SafeNameSettings,
): string {
	let result = rawFileName;

	replacements.forEach((replacement) => {
		result = replacement.replace(result);
	});

	if (settings.forceLowercase) {
		result = result.toLocaleLowerCase();
	}

	if (settings.trimWhitespace) {
		result = result.trim();
	}

	return result;
}

export function getNewAliases(
	existingAliases: unknown,
	newAlias: string,
): Result<string[], InsertAliasError> {
	let resultingAliases = [];

	if (Array.isArray(existingAliases)) {
		resultingAliases = structuredClone(existingAliases);
	} else if (
		typeof existingAliases === "undefined" ||
		existingAliases === null
	) {
		resultingAliases = [];
	} else {
		return failure({
			code: "not-array",
			data: {
				type: typeof existingAliases,
				// JSON.stringify can throw an exception when its input contains circular references or is a BigInt. I assume that those cannot happen in a frontmatter field.
				content: JSON.stringify(existingAliases),
			},
		});
	}

	// Prevent duplicate aliases
	if (!resultingAliases.includes(newAlias)) {
		resultingAliases.push(newAlias);
	}

	return success(resultingAliases);
}

export type InsertAliasError = {
	code: "not-array";
	data: { type: string; content: string };
};
