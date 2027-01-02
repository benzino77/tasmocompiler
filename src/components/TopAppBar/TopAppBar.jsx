import Box from '@mui/material/Box';
import styles from '../../styles/styles';
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import AppBar from '@mui/material/AppBar';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import LanguageIcon from '@mui/icons-material/Language';
import GitHub from '@mui/icons-material/GitHub';
import ContrastIcon from '@mui/icons-material/Contrast';
import LightModeIcon from '@mui/icons-material/LightMode';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import { FormattedMessage, useIntl } from 'react-intl';
import { Menu, MenuItem } from '@mui/material';
import { allMessages } from '../../locales/languages';

const THEME_MODE_OPTIONS = [
  { value: 'system', labelId: 'headerThemeSystem', Icon: ContrastIcon },
  { value: 'light', labelId: 'headerThemeLight', Icon: LightModeIcon },
  { value: 'dark', labelId: 'headerThemeDark', Icon: DarkModeIcon },
];

function ThemeModeToggle({ themeMode = 'system', changeThemeMode = () => {} }) {
  const intl = useIntl();

  return (
    <ToggleButtonGroup
      exclusive
      size='small'
      value={themeMode}
      onChange={(_, next) => {
        if (next) changeThemeMode(next);
      }}
      aria-label={intl.formatMessage({ id: 'headerThemeModeLabel' })}
      sx={styles.themeToggleGroup}
    >
      {THEME_MODE_OPTIONS.map(({ value, labelId, Icon }) => {
        const label = intl.formatMessage({ id: labelId });
        return (
          <Tooltip title={label} key={value}>
            <ToggleButton value={value} aria-label={label} sx={styles.themeToggleButton}>
              <Icon fontSize='small' />
            </ToggleButton>
          </Tooltip>
        );
      })}
    </ToggleButtonGroup>
  );
}

class TopAppBar extends Component {
  constructor(props) {
    super(props);
    this.state = { version: '', anchorEl: null };
  }

  componentDidMount() {
    fetch('/api/v1/tcversion')
      .then((res) => res.json())
      .then((ret) => {
        this.setState({ version: `v${ret.version}` });
      })
      .catch((error) => {
        this.setState({ version: '' });
      });
  }

  handleOpen = (event) => {
    this.setState({ anchorEl: event.currentTarget });
  };

  handleClose = (lang, locale) => {
    if (lang && lang !== locale) {
      const { changeLanguage } = this.props;
      changeLanguage(lang);
    }
    this.setState({ anchorEl: null });
  };

  render() {
    const { locale, changeLanguage, themeMode = 'system', changeThemeMode = () => {}, ...other } = this.props;
    const { version, anchorEl } = this.state;

    return (
      <Box sx={styles.root}>
        {/* <AppBar position="static" color="default" {...other} sx={styles.appbar}> */}
        <AppBar {...other} position='static' color='primary' enableColorOnDark>
          <Toolbar sx={styles.toolbar}>
            <Typography variant='h6' color='inherit'>
              TasmoCompiler {version}
            </Typography>

            <Box sx={styles.toolbarRight}>
              <ThemeModeToggle themeMode={themeMode} changeThemeMode={changeThemeMode} />
              <Tooltip title={<FormattedMessage id='headerProjectGithubPageTooltip' />}>
                <Box sx={styles.projectPageContainer}>
                  <Box
                    component='a'
                    href='https://github.com/benzino77/tasmocompiler'
                    target='_blank'
                    rel='noopener noreferrer'
                    sx={styles.projectPageLink}
                  >
                    <GitHub sx={styles.projectPageImg} />
                  </Box>
                </Box>
              </Tooltip>
              <Box
                sx={styles.language}
                role='button'
                tabIndex={0}
                aria-controls='langs-menu'
                aria-haspopup='true'
                onClick={this.handleOpen}
                onKeyPress={this.handleOpen}
              >
                <Typography color='inherit' sx={styles.language}>
                  {allMessages[locale].nativeName}
                  <LanguageIcon sx={styles.rightIcon} />
                </Typography>
              </Box>
            </Box>
            <Menu
              sx={styles.languageList}
              id='langs-menu'
              anchorEl={anchorEl}
              open={Boolean(anchorEl)}
              onClose={() => this.handleClose()}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              {Object.keys(allMessages)
                .sort()
                .map((lang) => {
                  return (
                    <MenuItem onClick={() => this.handleClose(lang, locale)} key={lang} selected={locale === lang}>
                      <Box component='img' src={allMessages[lang].flag} alt='' sx={styles.flagIcon} />
                      <Box sx={styles.languageName}>{allMessages[lang].nativeName}</Box>
                    </MenuItem>
                  );
                })}
            </Menu>
          </Toolbar>
        </AppBar>
      </Box>
    );
  }
}

ThemeModeToggle.propTypes = {
  themeMode: PropTypes.oneOf(['system', 'light', 'dark']),
  changeThemeMode: PropTypes.func,
};

TopAppBar.propTypes = {
  locale: PropTypes.string.isRequired,
  changeLanguage: PropTypes.func.isRequired,
  themeMode: PropTypes.oneOf(['system', 'light', 'dark']),
  changeThemeMode: PropTypes.func,
};

export default TopAppBar;
