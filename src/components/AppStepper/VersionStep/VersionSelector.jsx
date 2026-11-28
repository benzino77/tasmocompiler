import Box from '@mui/material/Box';
import styles from '../../../styles/styles';
import React from 'react';
import PropTypes from 'prop-types';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import { FormattedMessage } from 'react-intl';

function VersionSelector(props) {
  const { name, label, value, onChange, items, preselectedTasmotaGUILanguage } = props;

  return (
    <TextField
      value={value}
      onChange={onChange}
      name={name}
      id={`${name}-id`}
      label={label}
      sx={name === 'MY_LANGUAGE' ? styles.languageContainer : styles.versionContainer}
      select
    >
      {items.map((item) => (
        <MenuItem key={item.name || item} value={item.value || item}>
          {name !== 'MY_LANGUAGE' && (item === 'development' ? <FormattedMessage id='stepVersionDevelopment' /> : item)}
          {name === 'MY_LANGUAGE' && (
            <Box sx={styles.tasmotaLangSelector}>
              <Box component='img' sx={styles.flagIcon} src={item.flag} alt='' />
              <Box sx={styles.languageName}>
                <FormattedMessage id={item.name}>
                  {(text) => {
                    const suffix = preselectedTasmotaGUILanguage !== item.value ? ` / ${item.nativeName}` : '';
                    return `${text}${suffix}`;
                  }}
                </FormattedMessage>
              </Box>
            </Box>
          )}
        </MenuItem>
      ))}
    </TextField>
  );
}

VersionSelector.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.oneOfType([PropTypes.object, PropTypes.string]).isRequired,
  value: PropTypes.oneOfType([PropTypes.object, PropTypes.string]).isRequired,
  items: PropTypes.oneOfType([PropTypes.array]).isRequired,
  onChange: PropTypes.func.isRequired,
  preselectedTasmotaGUILanguage: PropTypes.string,
};

export default VersionSelector;
