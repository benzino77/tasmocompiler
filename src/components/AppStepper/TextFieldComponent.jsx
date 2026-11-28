import styles from '../../styles/styles';
import React from 'react';
import PropTypes from 'prop-types';
import TextField from '@mui/material/TextField';

function TextFieldComponent(props) {
  const { name, label, value, type, onChange, inputProps } = props;

  return (
    <TextField
      id={`${name}-id`}
      name={name}
      label={label}
      sx={styles.textField}
      value={value}
      onChange={onChange}
      margin='normal'
      type={type}
      slotProps={{ input: inputProps }}
    />
  );
}

TextFieldComponent.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.oneOfType([PropTypes.object, PropTypes.string]).isRequired,
  inputProps: PropTypes.oneOfType([PropTypes.object]),
  value: PropTypes.string.isRequired,
  type: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};

export default TextFieldComponent;
