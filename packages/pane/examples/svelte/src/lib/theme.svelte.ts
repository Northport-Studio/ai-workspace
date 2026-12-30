export const theme = $state({ dark: false });

export function setDark(dark: boolean): void {
  theme.dark = dark;
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
}
