import Box from '@mui/material/Box';
import styles from '../../../styles/styles';
import React from 'react';
import PropTypes from 'prop-types';
import FormControlLabel from '@mui/material/FormControlLabel';
import Tooltip from '@mui/material/Tooltip';
import Checkbox from '@mui/material/Checkbox';
import { FormattedMessage } from 'react-intl';

function FeaturesSelector(props) {
  const {
    value,
    onChange,
    item: { description, tooltip, name },
  } = props;

  return (
    <Box sx={styles.checkboxContainer}>
      <Tooltip title={tooltip ? <FormattedMessage id={tooltip} /> : ''}>
        <FormControlLabel
          control={<Checkbox checked={value} name={name} onChange={onChange} value={name} />}
          label={<FormattedMessage id={description} />}
        />
      </Tooltip>
    </Box>
  );
}

FeaturesSelector.propTypes = {
  value: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
  item: PropTypes.shape({
    description: PropTypes.string,
    tooltip: PropTypes.string,
    name: PropTypes.string,
  }).isRequired,
};

export default FeaturesSelector;
