import Box from '@mui/material/Box';
import styles from '../../styles/styles';
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import StepContent from '@mui/material/StepContent';
import FormControlLabel from '@mui/material/FormControlLabel';
import Checkbox from '@mui/material/Checkbox';
import Typography from '@mui/material/Typography';

import NextButton from './NextButton';
import ClearButton from './ClearButton';
import BackButton from './BackButton';
import TextFieldComponent from './TextFieldComponent';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { FormattedMessage } from 'react-intl';

class WifiStep extends Component {
  constructor(props) {
    super(props);
    this.state = {
      STA_SSID1: '',
      STA_PASS1: '',
      WIFI_IP_ADDRESS: '',
      WIFI_SUBNETMASK: '',
      WIFI_GATEWAY: '',
      WIFI_DNS: '',
      showPassword: false,
      staticIPEnabled: false,
    };

    if (localStorage.getItem('network') !== null) {
      this.state = JSON.parse(window.localStorage.getItem('network'));
      // do not show password per default, ever
      this.state.showPassword = false;
    }

    this.handleChange = this.handleChange.bind(this);
    this.handleChangeCheckBox = this.handleChangeCheckBox.bind(this);
    this.handleNext = this.handleNext.bind(this);
    this.handleClear = this.handleClear.bind(this);
    this.handleBack = this.handleBack.bind(this);
    this.handleClickShowPassword = this.handleClickShowPassword.bind(this);
    this.handleMouseDownPassword = this.handleMouseDownPassword.bind(this);
  }

  handleChange(event) {
    this.setState({ [event.target.name]: event.target.value });
  }

  handleChangeCheckBox(event) {
    // there is only one checkbox in this step
    this.setState({
      staticIPEnabled: event.target.checked,
      WIFI_IP_ADDRESS: '',
      WIFI_SUBNETMASK: '',
      WIFI_GATEWAY: '',
      WIFI_DNS: '',
    });
  }

  handleClickShowPassword(event) {
    this.setState({ showPassword: !this.state.showPassword });
  }

  handleMouseDownPassword(event) {
    event.preventDefault();
  }

  handleNext() {
    const { nextHandler } = this.props;
    window.localStorage.setItem('network', JSON.stringify(this.state));

    nextHandler({ network: this.state });
  }
  handleClear() {
    this.setState({
      STA_SSID1: '',
      STA_PASS1: '',
      WIFI_IP_ADDRESS: '',
      WIFI_SUBNETMASK: '',
      WIFI_GATEWAY: '',
      WIFI_DNS: '',
      showPassword: false,
      staticIPEnabled: false,
    });
    window.localStorage.removeItem('network');
  }
  handleBack() {
    const { backHandler } = this.props;
    backHandler();
  }

  render() {
    const { backHandler, nextHandler, ...other } = this.props;

    const {
      STA_SSID1,
      STA_PASS1,
      staticIPEnabled,
      WIFI_IP_ADDRESS,
      WIFI_SUBNETMASK,
      WIFI_GATEWAY,
      WIFI_DNS,
      showPassword,
    } = this.state;

    return (
      <Step {...other}>
        <StepLabel sx={styles.stepLabel}>
          <FormattedMessage id='stepWifiConfTitle' />
        </StepLabel>
        <StepContent>
          <Typography>
            <FormattedMessage id='stepWifiConfDesc' />
          </Typography>
          <Box component='form' noValidate autoComplete='off'>
            <Box sx={styles.actionsContainer}>
              <TextFieldComponent
                name='STA_SSID1'
                label={<FormattedMessage id='stepWifiConfSSID' />}

                value={STA_SSID1}
                onChange={this.handleChange}
              />
              <TextFieldComponent
                name='STA_PASS1'
                label={<FormattedMessage id='stepWifiConfPassword' />}

                type={showPassword ? 'text' : 'password'}
                value={STA_PASS1}
                onChange={this.handleChange}
                inputProps={{
                  endAdornment: (
                    <InputAdornment position='end'>
                      <IconButton
                        aria-label='toggle password visibility'
                        onClick={this.handleClickShowPassword}
                        onMouseDown={this.handleMouseDownPassword}
                      >
                        {showPassword ? <Visibility /> : <VisibilityOff />}
                      </IconButton>
                    </InputAdornment>
                  ),
                }}
              />
            </Box>
            <Box sx={styles.checkboxContainer}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={staticIPEnabled}
                    name='staticIPEnabled'
                    onChange={this.handleChangeCheckBox}
                    value='staticIPEnabled'
                  />
                }
                label={<FormattedMessage id='stepWifiConfStaticIP' />}
              />
            </Box>

            {staticIPEnabled && (
              <Box sx={styles.actionsContainer}>
                <TextFieldComponent
                  name='WIFI_IP_ADDRESS'
                  label={<FormattedMessage id='stepWifiConfIP' />}

                  value={WIFI_IP_ADDRESS}
                  onChange={this.handleChange}
                />
                <TextFieldComponent
                  name='WIFI_SUBNETMASK'
                  label={<FormattedMessage id='stepWifiConfMask' />}

                  value={WIFI_SUBNETMASK}
                  onChange={this.handleChange}
                />
                <TextFieldComponent
                  name='WIFI_GATEWAY'
                  label={<FormattedMessage id='stepWifiConfGateway' />}

                  value={WIFI_GATEWAY}
                  onChange={this.handleChange}
                />
                <TextFieldComponent
                  name='WIFI_DNS'
                  label={<FormattedMessage id='stepWifiConfDNS' />}

                  value={WIFI_DNS}
                  onChange={this.handleChange}
                />
              </Box>
            )}
          </Box>
          <Box sx={styles.actionsContainer}>
            <Box sx={styles.wrapper}>
              <BackButton disabled={false} onClick={this.handleBack} />
            </Box>
            <Box sx={styles.wrapper}>
              <ClearButton disabled={false} onClick={this.handleClear} />
            </Box>
            <Box sx={styles.wrapper}>
              <NextButton disabled={false} onClick={this.handleNext} />
            </Box>
          </Box>
        </StepContent>
      </Step>
    );
  }
}

WifiStep.propTypes = {
  nextHandler: PropTypes.func.isRequired,
  backHandler: PropTypes.func.isRequired,
};

export default WifiStep;
