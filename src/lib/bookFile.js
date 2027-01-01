// The PDF the student last uploaded, kept in memory for the current session so the panel
// view can render its pages without asking for the file again.
let current = null;
export function setBookFile(file) { current = file || null; }
export function getBookFile() { return current; }
