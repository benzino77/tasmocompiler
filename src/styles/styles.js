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
  }),
  projectPageImg: (theme) => ({
    width: '100%',
    height: '100%',
    color: theme.palette.background.paper,
    // filter: 'invert(95%) sepia(100%) saturate(0%) hue-rotate(125deg) brightness(102%) contrast(101%)',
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
    borderColor: theme.palette.primary.dark,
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
    color: 'default',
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
    borderColor: theme.palette.primary.dark,
    borderRadius: `${theme.shape.borderRadius}px`,
  }),
  donationImage: (theme) => ({
    width: 36,
    marginLeft: theme.spacing(1),
    marginRight: theme.spacing(1),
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
