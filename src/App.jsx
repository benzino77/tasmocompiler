import Box from '@mui/material/Box';
import React, { Component } from 'react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import Stepper from '@mui/material/Stepper';
import io from 'socket.io-client';
import { CompilationClient, readCompilationSession } from './compilationClient';
import { IntlProvider } from 'react-intl';

import styles from './styles/styles';
import TopAppBar from './components/TopAppBar/TopAppBar';
import SourceStep from './components/AppStepper/SourceStep';
import VersionStep from './components/AppStepper/VersionStep/VersionStep';
import WifiStep from './components/AppStepper/WifiStep';
import FeaturesStep from './components/AppStepper/FeaturesStep/FeaturesStep';
import CustomParametersStep from './components/AppStepper/CustomParametersStep';
import MessageBox from './components/MessageBox/MessageBox';
import DownloadLinks from './components/DownloadLinks/DownloadLinks';
import { allMessages, defaultLanguage } from './locales/languages';
import { tasmotaGUILanguages } from './components/AppStepper/VersionStep/Variables/Languages';
import availableFeatures from './components/AppStepper/FeaturesStep/AvailableFeatures';

import { StyledEngineProvider } from '@mui/material/styles';

const browserLanguage = navigator.language.toLocaleLowerCase();

console.log(`Detected browser language: ${browserLanguage}`);

let tcGUILanguage = defaultLanguage;

Object.keys(allMessages).some((l) => {
  const found = allMessages[l].browserLang.includes(browserLanguage);
  if (found) {
    tcGUILanguage = l;
  }
  return found;
});

console.log(`TasmoCompiler GUI language set to ${tcGUILanguage}`);

const theme = createTheme({
  palette: {
    primary: {
      main: '#3F51B5',
    },
    secondary: {
      main: '#F50057',
    },
  },
});

class App extends Component {
  constructor(props) {
    super(props);
    const previousCompilation = readCompilationSession();
    this.state = {
      activeStep: previousCompilation ? 4 : 0,
      tags: previousCompilation?.configuration?.tags || [],
      compiling: Boolean(previousCompilation),
      showMessageBox: Boolean(previousCompilation),
      showDownloadLinks: false,
      flashResult: null,
      compileMessages: previousCompilation?.log || '',
      features: previousCompilation?.features || {},
      network: previousCompilation?.configuration?.network || {},
      version: previousCompilation?.version || {},
      customParams: previousCompilation?.configuration?.customParams || '',
      tcGUILanguage,
    };
    this.handleNext = this.handleNext.bind(this);
    this.handleBack = this.handleBack.bind(this);
    this.handleCompile = this.handleCompile.bind(this);
    this.changeLanguage = this.changeLanguage.bind(this);
  }

  componentDidMount() {
    this.compilation = new CompilationClient(io(), (update) => this.setState(update));

    this.changeLanguage(this.state.tcGUILanguage);
  }

  componentWillUnmount() {
    this.compilation.dispose();
  }

  handleNext = (data) => {
    this.setState((state) => ({
      activeStep: state.activeStep + 1,
      ...data,
    }));
  };

  handleBack = () => {
    this.setState((state) => ({
      activeStep: state.activeStep - 1,
      compileMessages: '',
      showMessageBox: false,
      showDownloadLinks: false,
      flashResult: null,
    }));
  };

  handleCompile = (data) => {
    this.setState(
      {
        compiling: true,
        showMessageBox: true,
        compileMessages: '',
        showDownloadLinks: false,
        flashResult: null,
        ...data,
      },
      () => {
        const { network, features, version, customParams, tags } = this.state;
        this.compilation.start({ network, features, version, customParams, tags });
      }
    );
  };

  changeLanguage = (lang) => {
    tasmotaGUILanguages.sort((a, b) => {
      return allMessages[lang]['source'][a.name].localeCompare(allMessages[lang]['source'][b.name]);
    });
    availableFeatures.sort((a, b) => {
      return allMessages[lang]['source'][a.description].localeCompare(allMessages[lang]['source'][b.description]);
    });
    this.setState({ tcGUILanguage: lang });
  };

  render() {
    const {
      activeStep, tags, compiling, showMessageBox, showDownloadLinks, compileMessages, tcGUILanguage, flashResult, ...other
    } = this.state;

    const bnHandlersProps = {
      backHandler: this.handleBack,
      nextHandler: this.handleNext,
    };

    return (
      <ThemeProvider theme={theme}>
        <StyledEngineProvider injectFirst>
          <IntlProvider locale={tcGUILanguage} messages={allMessages[tcGUILanguage]['source']}>
            <Box sx={styles.root}>
              <TopAppBar {...this.props} locale={tcGUILanguage} changeLanguage={this.changeLanguage} />
              <Stepper activeStep={activeStep} orientation='vertical' sx={styles.stepper}>
                <SourceStep {...this.props} nextHandler={this.handleNext} key={1} />
                <WifiStep {...this.props} {...bnHandlersProps} key={2} />
                <FeaturesStep {...this.props} {...bnHandlersProps} key={3} />
                <CustomParametersStep {...this.props} {...bnHandlersProps} pstate={other} key={4} />
                <VersionStep
                  {...this.props}
                  repoTags={tags}
                  initialVersion={this.state.version}
                  backHandler={this.handleBack}
                  compileHandler={this.handleCompile}
                  compiling={compiling}
                  key={5}
                />
              </Stepper>
              {showMessageBox && <MessageBox {...this.props} compileMessages={compileMessages} />}
              {showDownloadLinks && (
                <DownloadLinks {...this.props} features={other.features} version={other.version} flashResult={flashResult} />
              )}
            </Box>
          </IntlProvider>
        </StyledEngineProvider>
      </ThemeProvider>
    );
  }
}

export default App;
