const styles = {
  toolbar: (theme) => ({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  }),
  toolbarRight: (theme) => ({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }),
  projectPageContainer: (theme) => ({
    width: 24,
    height: 24,
    marginRight: theme.spacing(2),
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }),
  projectPageLink: () => ({
    color: 'inherit',
    display: 'flex',
    alignItems: 'center',
  }),
  projectPageImg: () => ({
    width: '100%',
    height: '100%',
    color: 'inherit',
    display: 'block',
  }),
  themeToggleGroup: (theme) => ({
    marginRight: { xs: theme.spacing(1), sm: theme.spacing(2) },
    padding: '2px',
    gap: '2px',
    borderRadius: `${theme.shape.borderRadius}px`,
    backgroundColor: theme.custom?.togglePillBg || 'rgba(0, 0, 0, 0.16)',
    border: `1px solid ${theme.custom?.togglePillBorder || 'rgba(255, 255, 255, 0.28)'}`,
    '& .MuiToggleButtonGroup-grouped': {
      border: 0,
      borderRadius: `${theme.shape.borderRadius}px !important`,
      margin: 0,
    },
  }),
  themeToggleButton: (theme) => ({
    padding: '4px 6px',
    minWidth: 0,
    color: 'inherit',
    opacity: 0.78,
    '&:hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      opacity: 1,
    },
    '&.Mui-selected': {
      color: 'inherit',
      opacity: 1,
      backgroundColor: theme.custom?.togglePillActiveBg || 'rgba(255, 255, 255, 0.24)',
    },
    '&.Mui-selected:hover': {
      backgroundColor: theme.custom?.togglePillActiveBg || 'rgba(255, 255, 255, 0.30)',
    },
  }),
  language: (theme) => ({
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'center',
    cursor: 'pointer',
  }),
  languageList: (theme) => ({
    marginTop: theme.spacing(),
  }),
  flagIcon: (theme) => ({
    width: 24,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: theme.palette.divider,
  }),
  languageName: (theme) => ({
    marginLeft: theme.spacing(),
  }),
  root: (theme) => ({
    width: '100%',
  }),
  stepper: (theme) => ({
    marginLeft: theme.spacing(3),
    marginTop: theme.spacing(2),
  }),
  stepLabel: (theme) => ({
    '& .MuiStepLabel-label': { fontSize: theme.typography.body1.fontSize },
  }),
  button: (theme) => ({
    marginTop: theme.spacing(),
    marginRight: theme.spacing(),
  }),
  buttonProgress: (theme) => ({
    color: theme.palette.primary.main,
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: '-12px',
    marginLeft: '-12px',
  }),
  wrapper: (theme) => ({
    margin: theme.spacing(),
    position: 'relative',
  }),
  formControl: (theme) => ({
    margin: theme.spacing(),
    // display: 'flex',
    minWidth: 120,
  }),
  actionsContainer: (theme) => ({
    // marginBottom: theme.spacing(2),
    // marginTop: theme.spacing(),
    // marginRight: theme.spacing(),
    // marginLeft: theme.spacing(),
    margin: theme.spacing(2),
    minWidth: 240,
    maxWidth: '80%',
    display: 'flex',
    flexWrap: 'wrap',
  }),
  versionContainer: (theme) => ({
    margin: theme.spacing(),
    minWidth: 180,
  }),
  languageContainer: (theme) => ({
    margin: theme.spacing(),
    maxWidth: 440,
    minWidth: 180,
  }),
  tasmotaLangSelector: (theme) => ({
    display: 'flex',
    alignItems: 'center',
  }),
  textField: (theme) => ({
    // marginLeft: theme.spacing(),
    // marginRight: theme.spacing(),
    margin: theme.spacing(),
    width: 180,
  }),
  multiTextField: (theme) => ({
    margin: theme.spacing(),
    // width: 300,
  }),
  compileMessagesBox: (theme) => ({
    marginLeft: theme.spacing(3),
    marginTop: 0,
    maxWidth: '80%',
    ...(theme.custom?.console
      ? {
          '& .MuiOutlinedInput-root': {
            backgroundColor: theme.custom.console.background,
            color: theme.custom.console.text,
          },
        }
      : {}),
  }),
  inputFont: (theme) => ({
    // display: 'block',
    fontFamily: 'monospace',
  }),
  checkboxContainer: (theme) => ({
    marginBottom: 0,
    marginLeft: theme.spacing(),
    minWidth: 230,
    maxWidth: 230,
  }),
  radioContainer: (theme) => ({
    marginBottom: 0,
    marginLeft: theme.spacing(),
    minWidth: 230,
    maxWidth: 230,
  }),
  featuresHeaderContainer: (theme) => ({
    display: 'flex',
    gap: theme.spacing(),
  }),
  chipTypesContainer: () => ({}),
  links: (theme) => ({
    marginLeft: theme.spacing(3),
    marginBottom: theme.spacing(3),
  }),
  donationLinks: (theme) => ({
    marginLeft: theme.spacing(3),
    marginTop: theme.spacing(3),
    marginBottom: theme.spacing(3),
    padding: theme.spacing(1),
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '80%',
    position: 'relative',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: theme.custom?.donationBorder || theme.palette.primary.dark,
    backgroundColor: theme.palette.mode === 'dark' ? theme.palette.background.paper : 'transparent',
    borderRadius: `${theme.shape.borderRadius}px`,
  }),
  donationImage: (theme) => ({
    width: 36,
    marginLeft: theme.spacing(1),
    marginRight: theme.spacing(1),
  }),
  donationGithubImage: (theme) => ({
    filter: theme.custom?.githubDonationFilter || 'none',
  }),
  rightIcon: (theme) => ({
    marginLeft: theme.spacing(),
  }),
  leftIcon: (theme) => ({
    marginRight: theme.spacing(),
  }),
  downloadButtons: (theme) => ({
    marginRight: theme.spacing(2),
    marginTop: theme.spacing(),
    marginBottom: theme.spacing(),
    position: 'relative',
  }),
  boardsDivider: (theme) => ({
    marginTop: theme.spacing(),
    marginBottom: theme.spacing(),
  }),
};

export default styles;
