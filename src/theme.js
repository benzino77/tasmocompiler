import { createTheme } from '@mui/material/styles';

export const THEME_MODE_STORAGE_KEY = 'tasmocompiler.themeMode';
export const THEME_MODES = ['system', 'light', 'dark'];

const THEME_COLORS = {
  light: '#3F51B5',
  dark: '#1F274D',
};

export function isValidThemeMode(value) {
  return THEME_MODES.includes(value);
}

export function readThemeMode() {
  try {
    const stored = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    return isValidThemeMode(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemeMode(mode) {
  if (!isValidThemeMode(mode)) return;
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (e.g. private mode or disabled storage)
  }
}

export function getSystemPrefersDark() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

export function resolveThemePaletteMode(themeMode, systemPrefersDark) {
  if (themeMode === 'dark' || themeMode === 'light') {
    return themeMode;
  }
  return systemPrefersDark ? 'dark' : 'light';
}

export function subscribeSystemTheme(listener) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (event) => listener(Boolean(event.matches));

  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }

  if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(handler);
    return () => mediaQuery.removeListener(handler);
  }

  return () => {};
}

export function applyDocumentTheme(paletteMode) {
  if (typeof document === 'undefined') return;
  const mode = paletteMode === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', THEME_COLORS[mode]);
  }
}

export function createAppTheme(paletteMode) {
  if (paletteMode === 'dark') {
    return createTheme({
      palette: {
        mode: 'dark',
        primary: {
          main: '#7986CB',
          light: '#9FA8DA',
          dark: '#5C6BC0',
          contrastText: '#FFFFFF',
        },
        secondary: {
          main: '#FF4081',
        },
        error: {
          main: '#F47067',
        },
        background: {
          default: '#121212',
          paper: '#1E1E1E',
        },
        text: {
          primary: '#E8EAF6',
          secondary: '#A8B0C2',
        },
        divider: '#2E3244',
      },
      components: {
        MuiAppBar: {
          styleOverrides: {
            colorPrimary: {
              backgroundColor: '#1F274D',
              color: '#E8EAF6',
              backgroundImage: 'none',
              borderBottom: '1px solid #2E3868',
            },
          },
        },
        MuiButton: {
          styleOverrides: {
            root: {
              variants: [
                {
                  props: { variant: 'contained', color: 'primary' },
                  style: {
                    '--variant-containedBg': '#5C6BC0',
                    '--variant-containedColor': '#FFFFFF',
                    '@media (hover: hover)': {
                      '&:hover': {
                        '--variant-containedBg': '#4E5DB3',
                      },
                    },
                  },
                },
              ],
            },
          },
        },
        MuiStepContent: {
          styleOverrides: {
            root: {
              borderLeftColor: '#363A4F',
            },
          },
        },
        MuiStepIcon: {
          styleOverrides: {
            root: {
              color: '#5A607A',
              '&.Mui-active': {
                color: '#5C6BC0',
              },
              '&.Mui-completed': {
                color: '#5C6BC0',
              },
            },
            text: {
              fill: '#FFFFFF',
            },
          },
        },
        MuiStepConnector: {
          styleOverrides: {
            line: {
              borderColor: '#363A4F',
            },
          },
        },
        MuiOutlinedInput: {
          styleOverrides: {
            root: {
              backgroundColor: '#1A1B22',
              '& .MuiOutlinedInput-notchedOutline': {
                borderColor: '#393D52',
              },
              '&:hover .MuiOutlinedInput-notchedOutline': {
                borderColor: '#5C6BC0',
              },
            },
          },
        },
        MuiPaper: {
          styleOverrides: {
            root: {
              backgroundImage: 'none',
            },
          },
        },
      },
      custom: {
        flashButton: {
          main: '#26A69A',
          hover: '#00897B',
          contrastText: '#061E1C',
        },
        console: {
          background: '#0D0F14',
          text: '#D6DCED',
        },
        donationBorder: '#5C6BC0',
        githubDonationFilter: 'invert(92%) sepia(8%) saturate(260%) hue-rotate(195deg) brightness(102%) contrast(96%)',
        togglePillBg: 'rgba(0, 0, 0, 0.26)',
        togglePillBorder: 'rgba(232, 234, 246, 0.22)',
        togglePillActiveBg: 'rgba(121, 134, 203, 0.34)',
      },
    });
  }

  return createTheme({
    palette: {
      mode: 'light',
      primary: {
        main: '#3F51B5',
      },
      secondary: {
        main: '#F50057',
      },
    },
    custom: {
      flashButton: {
        main: '#00695C',
        hover: '#004D40',
        contrastText: '#FFFFFF',
      },
      console: {
        background: '#FFFFFF',
        text: 'rgba(0, 0, 0, 0.87)',
      },
      donationBorder: '#303F9F',
      githubDonationFilter: 'none',
      togglePillBg: 'rgba(0, 0, 0, 0.16)',
      togglePillBorder: 'rgba(255, 255, 255, 0.28)',
      togglePillActiveBg: 'rgba(255, 255, 255, 0.24)',
    },
  });
}

const themeCache = new Map();

export function getAppTheme(paletteMode) {
  const mode = paletteMode === 'dark' ? 'dark' : 'light';
  if (!themeCache.has(mode)) {
    themeCache.set(mode, createAppTheme(mode));
  }
  return themeCache.get(mode);
}
