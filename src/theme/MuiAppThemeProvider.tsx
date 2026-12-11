import React, { useMemo } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { useTheme } from './theme';

/**
 * Reads a CSS custom property from the document root (see src/styles/theme.css).
 * MUI derives contrast text and hover shades from the palette, so it needs real
 * colours rather than `var(...)`; they are resolved whenever the theme switches.
 */
export function readCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/**
 * MUI palette that follows the app `data-theme` so Low Code form controls
 * (Select, TextField, Checkbox) match light and dark canvas chrome. The colours
 * come from the theme variables; the literals are fallbacks only.
 */
export const MuiAppThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isDark } = useTheme();
  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode: isDark ? 'dark' : 'light',
          primary: { main: readCssVar('--v-brand', '#049484') },
          background: {
            default: readCssVar('--v-page-bg', isDark ? '#0b1220' : '#f7f8fa'),
            paper: readCssVar('--v-surface', isDark ? '#1e293b' : '#ffffff'),
          },
          text: {
            primary: readCssVar('--v-text', isDark ? '#f1f5f9' : '#0f172a'),
            secondary: readCssVar('--v-text-secondary', isDark ? '#cbd5e1' : '#4b5563'),
          },
          divider: readCssVar('--v-border', isDark ? '#334155' : '#e5e7eb'),
        },
        components: {
          MuiOutlinedInput: {
            styleOverrides: {
              root: {
                backgroundColor: 'var(--v-input-bg)',
                color: 'var(--v-text)',
              },
            },
          },
          MuiPaper: {
            styleOverrides: {
              root: {
                backgroundColor: 'var(--v-surface)',
                backgroundImage: 'none',
                color: 'var(--v-text)',
              },
            },
          },
        },
      }),
    [isDark],
  );

  return <ThemeProvider theme={theme}>{children}</ThemeProvider>;
};
