import { TFile } from "obsidian";
import { Path } from "./utils/path";
import {
	describeNormalizeError,
	getSafeFilename,
	NormalizeError,
	SafeNameSettings,
} from "./safe-name";
import { PathMap } from "./utils/pathMap";
import { Replacement } from "./replacement";

export async function getRenameReport(
	allFiles: TFile[],
	replacements: Replacement[],
	safeNameSettings: SafeNameSettings,
): Promise<string> {
	const { filesToRename, conflictingFiles, invalidFiles } =
		await getFilesToRename(allFiles, replacements, safeNameSettings);

	const totalUnsafeFiles =
		filesToRename.length + conflictingFiles.length + invalidFiles.length;
	if (totalUnsafeFiles === 0) {
		return `All ${allFiles.length} files are already sync-safe.`;
	}

	const escapeCell = (text: string) => text.replace(/\|/g, "\\|");
	const fileCells = (file: TFile) =>
		`[[${file.path}]] | ${escapeCell(file.name)}`;

	const problemRows = [
		...conflictingFiles.map((entry) => ({
			path: entry.file.path,
			row: `| ${fileCells(entry.file)} | ${escapeCell(entry.safeName)} | No, already exists: [[${entry.conflictingPath.toRelativeString()}]] |`,
		})),
		...invalidFiles.map(({ file, error }) => {
			const resultingName =
				error.code === "too-long"
					? "-"
					: error.data.attempted === ""
						? "(empty)"
						: `\`${escapeCell(error.data.attempted)}\``;
			return {
				path: file.path,
				row: `| ${fileCells(file)} | ${resultingName} | No, name ${describeNormalizeError(error)} |`,
			};
		}),
	]
		.sort((left, right) => left.path.localeCompare(right.path))
		.map((entry) => entry.row);

	const renameRows = [...filesToRename]
		.sort((left, right) => left.file.path.localeCompare(right.file.path))
		.map(
			(entry) =>
				`| ${fileCells(entry.file)} | ${escapeCell(entry.safeName)} | Yes |`,
		);

	const problemCount = conflictingFiles.length + invalidFiles.length;
	const safeCount = allFiles.length - totalUnsafeFiles;
	const summary = `${totalUnsafeFiles} files should be renamed to be sync-safe: ${filesToRename.length} can be renamed, ${problemCount} have problems. ${safeCount} files are already sync-safe.`;
	const tableHeading =
		"| Current path | Current name | Safe name | Rename possible |\n|---|---|---|---|";

	return `${summary}\n\n${tableHeading}\n${[...problemRows, ...renameRows].join("\n")}`;
}

export async function getFilesToRename(
	allFiles: TFile[],
	replacements: Replacement[],
	safeNameSettings: SafeNameSettings,
): Promise<FileRenameResult> {
	const pathMap = PathMap.fromFiles(allFiles);

	let filesToRename: FileRenameInfo[] = [];
	let conflictingFiles: FileConflictInfo[] = [];
	const invalidFiles: InvalidFileInfo[] = [];

	allFiles.forEach((file) => {
		const safeNameResult = getSafeFilename(
			file,
			replacements,
			safeNameSettings,
		);
		if (!safeNameResult.success) {
			invalidFiles.push({ file, error: safeNameResult.error });
			return;
		}
		const safeName = safeNameResult.data;
		const isAlreadySafe = file.name === safeName;

		if (isAlreadySafe) {
			return;
		}

		const newPath = Path.forRenamedFile(file, safeName);
		const conflictingPath = pathMap.getRenameConflictPath({
			currentPath: Path.fromFile(file),
			newPath,
		});
		if (conflictingPath === undefined) {
			filesToRename.push({
				safeName,
				file,
			});
		} else {
			conflictingFiles.push({
				safeName,
				file,
				conflictingPath,
			});
		}
	});

	return {
		filesToRename,
		conflictingFiles,
		invalidFiles,
		pathMap,
	};
}

export type FileRenameResult = {
	filesToRename: FileRenameInfo[];
	conflictingFiles: FileConflictInfo[];
	/** Files for which the replacement rules produce no usable name. */
	invalidFiles: InvalidFileInfo[];
	pathMap: PathMap;
};

export type InvalidFileInfo = {
	file: TFile;
	error: NormalizeError;
};

export type FileRenameInfo = {
	safeName: string;
	file: TFile;
};

export type FileConflictInfo = FileRenameInfo & {
	conflictingPath: Path;
};
