// next/font/google only runs inside Next's compiler; under Vitest every font is a plain stub.
type FontStub = { className: string; variable: string; style: { fontFamily: string } };

const font = (): FontStub => ({ className: "", variable: "", style: { fontFamily: "" } });

export const Orbitron = font;
export const Inter = font;
export const Outfit = font;
