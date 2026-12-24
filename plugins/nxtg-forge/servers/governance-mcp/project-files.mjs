// Reading files of the open project, which may come from someone else: a link to a device never ends, a pipe waits
// for a writer, and a huge file fills the memory. Only regular files up to a limit are read.
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";

export const MAX_BYTES = 16 * 1024 * 1024;

/** The text of a regular file of at most `max` bytes. Throws for anything else, as readFileSync does for a missing one. */
export function readProjectFile(path, max = MAX_BYTES) {
  // The mode has no effect, nothing is created here. CodeQL asks for one on every open that may be in the temporary folder.
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0), 0o600);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error("not a regular file");
    if (st.size > max) throw new Error(`larger than ${max} bytes`);
    return readFileSync(fd, "utf8");
  } finally { closeSync(fd); }
}
