import { Replacement } from "./replacement";
import { failure, Result, success } from "./utils/result";

export const baseCharacters = "-a-zA-Z0-9._ ";

export type SafeNameSettings = {
	forceLowercase: boolean;
	trimWhitespace: boolean;
	/** Longest allowed name, including the file extension. */
	maxNameLength: number;
};

/**
 * Default for the longest allowed name. Most file systems limit names to 255
 * bytes. The limit is also applied while a name is being normalized, which
 * aborts early for replacement rules that grow their input (e.g. `a` → `aa`,
 * repeated) instead of exhausting memory.
 */
export const defaultMaxNameLength = 255;

export type NormalizeError =
	| { code: "too-long"; data: { maxLength: number } }
	| { code: "empty"; data: { attempted: string } }
	| { code: "only-dots"; data: { attempted: string } }
	| { code: "path-separator"; data: { attempted: string } };

export function describeNormalizeError(error: NormalizeError): string {
	switch (error.code) {
		case "too-long":
			return `is longer than ${error.data.maxLength} characters`;
		case "empty":
			return "is empty";
		case "only-dots":
			return "consists only of dots";
		case "path-separator":
			// A backslash is followed by a space so Markdown does not treat it as an escape.
			return "contains a path separator such as / (slash) or \\ (backslash)";
	}
}

export function getSafeFilename(
	file: { basename: string; extension: string },
	replacements: Replacement[],
	settings: SafeNameSettings,
): Result<string, NormalizeError> {
	const result = normalize(file.basename, replacements, settings);
	if (!result.success) {
		const error = result.error;
		if (error.code === "too-long" || file.extension === "") {
			return result;
		}
		return failure({
			...error,
			data: { attempted: error.data.attempted + "." + file.extension },
		});
	}
	if (file.extension === "") {
		return result;
	}
	const fullName = result.data + "." + file.extension;
	if (fullName.length > settings.maxNameLength) {
		return failure({
			code: "too-long",
			data: { maxLength: settings.maxNameLength },
		});
	}
	return success(fullName);
}

export const getSafeFoldername = normalize;

export function normalize(
	rawFileName: string,
	replacements: Replacement[],
	settings: SafeNameSettings,
): Result<string, NormalizeError> {
	let result = rawFileName;

	if (settings.forceLowercase) {
		result = result.toLocaleLowerCase();
	}

	for (const replacement of replacements) {
		result = replacement.replace(result);
		if (result.length > settings.maxNameLength) {
			return failure({
				code: "too-long",
				data: { maxLength: settings.maxNameLength },
			});
		}
	}

	if (settings.trimWhitespace) {
		result = result.trim();
	}

	// The check inside the loop above does not run when no replacement applies.
	if (result.length > settings.maxNameLength) {
		return failure({
			code: "too-long",
			data: { maxLength: settings.maxNameLength },
		});
	}

	if (result.trim() === "") {
		return failure({ code: "empty", data: { attempted: result } });
	}

	// "." and ".." refer to folders, and a name of only dots looks empty.
	if (/^\.+$/.test(result)) {
		return failure({ code: "only-dots", data: { attempted: result } });
	}

	// A separator would move the file to another folder or escape the vault.
	if (/[/\\]/.test(result)) {
		return failure({
			code: "path-separator",
			data: { attempted: result },
		});
	}

	return success(result);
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
