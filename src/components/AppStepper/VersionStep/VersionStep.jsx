import Box from '@mui/material/Box';
import styles from '../../../styles/styles';
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import StepContent from '@mui/material/StepContent';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import { FormattedMessage } from 'react-intl';

import BackButton from '../BackButton';
import CompileButton from '../CompileButton';
import VersionSelector from './VersionSelector';
import { tasmotaGUILanguages, preselectedTasmotaGUILanguage } from './Variables/Languages';

class VersionStep extends Component {
  constructor(props) {
    super(props);

    this.state = {
      tasmotaVersion: 'development',
      MY_LANGUAGE: preselectedTasmotaGUILanguage,
      message: '',
      ...props.initialVersion,
    };

    this.handleChange = this.handleChange.bind(this);
    this.handleCompile = this.handleCompile.bind(this);
    this.handleBack = this.handleBack.bind(this);
  }

  handleChange(event) {
    this.setState({ [event.target.name]: event.target.value });
  }

  handleCompile() {
    const { compileHandler } = this.props;
    compileHandler({ version: this.state });
  }

  handleBack() {
    const { backHandler } = this.props;
    backHandler();
  }

  componentDidUpdate(prevProps, prevState) {
    const { repoTags } = this.props;
    if (repoTags.length !== prevProps.repoTags.length) {
      this.setState({
        tasmotaVersion: repoTags[repoTags.length - 1],
      });
    }
  }

  render() {
    const { message, tasmotaVersion, MY_LANGUAGE } = this.state;

    const { backHandler, repoTags, compiling, compileHandler, initialVersion, ...other } = this.props;

    return (
      <Step {...other}>
        <StepLabel error={message.length > 0 && other.active} sx={styles.stepLabel}>
          <FormattedMessage id='stepVersionTitle' />
        </StepLabel>
        <StepContent>
          <Typography>
            <FormattedMessage id='stepVersionDesc' />
          </Typography>
          <Box component='form' sx={styles.actionsContainer} autoComplete='off'>
            <VersionSelector
              items={repoTags}
              name='tasmotaVersion'
              value={tasmotaVersion}
              label={<FormattedMessage id='stepVersionTasmota' />}
              onChange={this.handleChange}

            />
            <VersionSelector
              items={tasmotaGUILanguages}
              name='MY_LANGUAGE'
              value={MY_LANGUAGE}
              label={<FormattedMessage id='stepVersionLanguage' />}
              onChange={this.handleChange}

              preselectedTasmotaGUILanguage={preselectedTasmotaGUILanguage}
            />
          </Box>
          <Box sx={styles.actionsContainer}>
            <Box sx={styles.wrapper}>
              <BackButton disabled={compiling} onClick={this.handleBack} />
            </Box>
            <Box sx={styles.wrapper}>
              <CompileButton disabled={compiling} onClick={this.handleCompile} />
              {compiling && <CircularProgress size={24} sx={styles.buttonProgress} />}
            </Box>
          </Box>
          {message && (
            <Typography color='error' variant='subtitle1'>
              Error:
              {message}
            </Typography>
          )}
        </StepContent>
      </Step>
    );
  }
}

VersionStep.propTypes = {
  repoTags: PropTypes.oneOfType([PropTypes.array]).isRequired,
  compiling: PropTypes.bool.isRequired,
  compileHandler: PropTypes.func.isRequired,
  backHandler: PropTypes.func.isRequired,
};

export default VersionStep;
