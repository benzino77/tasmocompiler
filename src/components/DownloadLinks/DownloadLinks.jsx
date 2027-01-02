import Box from '@mui/material/Box';
import styles from '../../styles/styles';
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import CloudDownloadIcon from '@mui/icons-material/CloudDownload';
import { FormattedMessage } from 'react-intl';
import BrowserFlash from './BrowserFlash';

class DownloadLinks extends Component {
  constructor(props) {
    super(props);
    this.downloadLinksElement = React.createRef();
  }

  componentDidMount() {
    // this.downloadLinksElement.current.scrollIntoView({
    //   block: 'end',
    //   inline: 'nearest',
    //   behavior: 'smooth'
    // });
    this.downloadLinksElement.current.scrollIntoView(false);
  }

  render() {
    const { features, version, flashResult } = this.props;
    const isEsp8266 = features.board.chip_type === 'esp8266';
    const isEsp32 = features.board.chip_type === 'esp32';
    const envPath = features.board.platformio_env_name;

    return (
      <Box ref={this.downloadLinksElement}>
        <Box sx={styles.donationLinks}>
          <Typography>If TasmoCompiler is useful to You, please consider supporting the project:</Typography>
          <a href='https://ko-fi.com/benzino77' target='_blank' rel='noopener noreferrer'>
            <Box component='img' src='img/kofi.svg' alt='ko-fi' sx={styles.donationImage} />
          </a>
          <a href='https://github.com/sponsors/benzino77' target='_blank' rel='noopener noreferrer'>
            <Box component='img' src='img/github.svg' alt='github sponsor' sx={[styles.donationImage, styles.donationGithubImage]} />
          </a>
          <a href='https://paypal.me/tasmocompiler' target='_blank' rel='noopener noreferrer'>
            <Box component='img' src='img/paypal.svg' alt='paypal' sx={styles.donationImage} />
          </a>
        </Box>

        <BrowserFlash key={flashResult?.jobId} result={flashResult} board={features.board} version={version?.tasmotaVersion} />
        <Typography variant='caption' sx={styles.links}>
          <FormattedMessage id='stepDownload' />
        </Typography>
        <Box sx={styles.links}>
          <Button
            variant='contained'
            color='primary'
            href={`/download/${envPath}.bin`}
            sx={styles.downloadButtons}
          >
            firmware.bin
            <CloudDownloadIcon sx={styles.rightIcon} />
          </Button>
          {isEsp8266 && (
            <Button
              variant='contained'
              color='primary'
              href={`/download/${envPath}.bin.gz`}
              sx={styles.downloadButtons}
            >
              firmware.bin.gz
              <CloudDownloadIcon sx={styles.rightIcon} />
            </Button>
          )}
          {isEsp32 && (
            <Button
              variant='contained'
              color='primary'
              href={`/download/${envPath}.factory.bin`}
              sx={styles.downloadButtons}
            >
              firmware.factory.bin
              <CloudDownloadIcon sx={styles.rightIcon} />
            </Button>
          )}
          <Button
            variant='contained'
            color='primary'
            href='/download/platformio_override.ini'
            sx={styles.downloadButtons}
          >
            platformio_override.ini
            <CloudDownloadIcon sx={styles.rightIcon} />
          </Button>
          <Button
            variant='contained'
            color='primary'
            href='/download/user_config_override.h'
            sx={styles.downloadButtons}
          >
            user_config_override.h
            <CloudDownloadIcon sx={styles.rightIcon} />
          </Button>
        </Box>
      </Box>
    );
  }
}

DownloadLinks.propTypes = {
  features: PropTypes.oneOfType([PropTypes.object]).isRequired,
};

export default DownloadLinks;
