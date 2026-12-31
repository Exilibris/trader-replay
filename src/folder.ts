import { createHash, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** What a run folder belongs to. If one part differs, its answers belong to another run. */
export type Identity = { prices: string; questions: string; model: string };

export const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Opens the folder of a run, or refuses it. */
export function openFolder(folder: string, identity: Identity) {
  mkdirSync(folder, { recursive: true });
  // List first: another process writes run.json before its first .asked file.
  const used = readdirSync(folder).some((name) => /\.(asked|answer)$/.test(name));
  const runFile = join(folder, "run.json");
  if (!existsSync(runFile)) {
    if (used) throw new Error(`REFUSED: ${folder} holds answers but no run.json. Nothing was asked.`);
    createWhole(runFile, JSON.stringify(identity, null, 2));
  }
  const saved = JSON.parse(readFileSync(runFile, "utf8")) as Identity;
  for (const part of ["prices", "questions", "model"] as const) {
    if (saved[part] !== identity[part]) {
      throw new Error(`REFUSED: ${part} changed since ${folder} was started. Nothing was asked. Use a new folder.`);
    }
  }

  const askedFile = (moment: string) => join(folder, `${moment}.asked`);
  const answerFile = (moment: string) => join(folder, `${moment}.answer`);
  return {
    askedFile,
    /** The saved answer, or undefined. */
    answer(moment: string): string | undefined {
      return existsSync(answerFile(moment)) ? readFileSync(answerFile(moment), "utf8") : undefined;
    },
    /** True for the one caller that may ask this question. The file stays, also if that caller dies. */
    claim(moment: string, question: string): boolean {
      return created(() => writeFileSync(askedFile(moment), question, { flag: "wx" }));
    },
    save(moment: string, answer: string): void {
      const temporary = temporaryName(answerFile(moment));
      writeFileSync(temporary, answer);
      renameSync(temporary, answerFile(moment));
    },
  };
}

const temporaryName = (file: string) => `${file}.${randomUUID()}.tmp`;

/** Creates a file that nobody can see half written. If it exists already, that one stays. */
function createWhole(file: string, text: string): void {
  const temporary = temporaryName(file);
  writeFileSync(temporary, text);
  created(() => linkSync(temporary, file));
  rmSync(temporary);
}

function created(create: () => void): boolean {
  try {
    create();
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}
