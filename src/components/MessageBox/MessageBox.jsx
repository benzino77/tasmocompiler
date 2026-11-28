import styles from '../../styles/styles';
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import TextField from '@mui/material/TextField';
import { FormattedMessage } from 'react-intl';

class MessageBox extends Component {
  constructor(props) {
    super(props);
    this.messageBoxElement = React.createRef();
  }

  componentDidUpdate() {
    this.messageBoxElement.current.scrollTop = this.messageBoxElement.current.scrollHeight;
  }

  render() {
    const { compileMessages } = this.props;

    return (
      <TextField
        name='compileMessages'
        label={<FormattedMessage id='stepVersionCompProgress' />}
        fullWidth
        multiline
        minRows={9}
        maxRows={9}
        sx={styles.compileMessagesBox}
        value={compileMessages}
        variant='outlined'
        margin='normal'
        inputRef={this.messageBoxElement}
        slotProps={{ input: { sx: styles.inputFont, readOnly: true } }}
      />
    );
  }
}

MessageBox.propTypes = {
  compileMessages: PropTypes.string.isRequired,
};

export default MessageBox;
