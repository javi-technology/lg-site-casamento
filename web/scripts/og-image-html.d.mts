export interface OgFonts {
  display: string;
  sans: string;
}
export function siteFonts(fontsourceDir: string): OgFonts;
export function ogImageHtml(options: { coupleNames: string; fonts: OgFonts }): string;
export function coupleNamesFrom(source: string): string;
