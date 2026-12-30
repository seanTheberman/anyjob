type Evidence = { image_type?: string | null; title?: string | null; description?: string | null };

// Reserve explicitly labelled sides first. An old unlabelled file may fill
// only one remaining slot. Replacing the same side never supplies both.
export function documentSides<T extends Evidence>(files: T[]) {
  const docs = files.filter((file) => file.image_type === "id_document");
  const label = (file: T) => [file.title, file.description].join(" ").toLowerCase();
  const front = docs.find((file) => /\bfront\b/.test(label(file)));
  const back = docs.find((file) => file !== front && /\bback\b/.test(label(file)));
  const unknown = docs.filter((file) => !/\b(front|back)\b/.test(label(file)));
  return { front: front ?? unknown.shift(), back: back ?? unknown.shift() };
}

export function documentSideFiles<T extends Evidence>(files: T[], side: "front" | "back") {
  const file = documentSides(files)[side];
  return file ? [file] : [];
}
