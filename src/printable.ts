const CONTROL_CHARACTERS = /\p{Cc}+/gu;

// Another program writes this text: raw, it could drive the owner's terminal.
export const printable = (text: string): string =>
  text.replace(CONTROL_CHARACTERS, ' ').trim();
