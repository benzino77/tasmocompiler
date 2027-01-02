import React, { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import UsbIcon from '@mui/icons-material/Usb';
import { FormattedMessage, useIntl } from 'react-intl';
import styles from '../../styles/styles';
import { flashSerial, hasSupportedFlashLayout } from './serialFlash';

const flashButtonStyles = (theme) => ({
  bgcolor: theme.custom?.flashButton?.main || '#00695c',
  color: theme.custom?.flashButton?.contrastText || '#fff',
  '&:hover': { bgcolor: theme.custom?.flashButton?.hover || '#004d40' },
});
const flashErrors = new Set(['flashMismatch', 'flashCapacityUnknown', 'flashCapacitySmall', 'flashProtected', 'flashResetFailed']);

function preventUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

export default function BrowserFlash({ result, board, version }) {
  const intl = useIntl();
  const [preparation, setPreparation] = useState({});
  const [dialog, setDialog] = useState(null);
  const active = useRef(false);
  const flashImage = result?.flashImage;
  const secure = window.isSecureContext === true;
  const serialSupported = typeof navigator.serial?.requestPort === 'function';
  const supportedImage = hasSupportedFlashLayout(flashImage) &&
    Number.isFinite(flashImage.expiresAt);
  const canPrepare = supportedImage && secure && serialSupported;

  useEffect(() => {
    if (!canPrepare) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function prepare() {
      try {
        if (flashImage.expiresAt <= Date.now()) throw new Error('Flash image expired');
        const response = await fetch(`/api/v1/compile/${encodeURIComponent(result.jobId)}/flash-image`, {
          signal, cache: 'no-store', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
          headers: { 'X-Compile-Owner': result.ownerToken },
        });
        const contentType = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
        if (!response.ok || contentType !== 'application/octet-stream') throw new Error('Flash image unavailable');
        const data = new Uint8Array(await response.arrayBuffer());
        if (!data.length) throw new Error('Flash image is empty');
        if (!signal.aborted) setPreparation({ data });
      } catch {
        if (!signal.aborted) setPreparation({ failed: true });
      }
    }
    prepare();
    return () => controller.abort();
  }, [canPrepare, flashImage, result]);

  async function choosePortAndFlash() {
    if (active.current || !preparation.data) return;
    active.current = true;
    let selected = false;
    try {
      // Call requestPort directly from the confirmation/Retry click, before any await or import.
      const portRequest = navigator.serial.requestPort();
      setDialog({ status: 'flashPicking' });
      const port = await portRequest;
      selected = true;
      window.addEventListener('beforeunload', preventUnload);
      setDialog({ status: 'flashChecking' });
      const esptool = await import('esptool-js');
      await flashSerial(esptool, port, flashImage, preparation.data, (progress) => {
        setDialog({ status: 'flashWriting', progress });
      });
      setDialog({ status: 'flashSuccess' });
    } catch (error) {
      const code = error?.code;
      const status = !selected && error?.name === 'NotFoundError' ? 'flashPickerCancelled'
        : (flashErrors.has(code) ? code : 'flashSerialError');
      setDialog({ status, error: status !== 'flashPickerCancelled' });
    } finally {
      window.removeEventListener('beforeunload', preventUnload);
      active.current = false;
    }
  }

  if (!supportedImage) return null;
  if (!canPrepare) {
    return (
      <Typography variant='body2' sx={[styles.links, { mr: 3 }]}>
        <FormattedMessage id={secure ? 'flashUnsupported' : 'flashInsecure'} />
      </Typography>
    );
  }

  const target = { board: board.description || board.name, environment: board.platformio_env_name, version };
  const confirming = dialog?.status === 'confirm';
  const retry = dialog && !confirming && dialog.status !== 'flashSuccess' && dialog.status !== 'flashResetFailed';
  const busy = ['flashPicking', 'flashChecking', 'flashWriting'].includes(dialog?.status);
  const dismiss = () => { if (!active.current) setDialog(null); };

  return (
    <Box component='section' aria-labelledby='browser-flash-heading' sx={[styles.links, { mr: 3 }]}>
      <Typography id='browser-flash-heading' component='h2' variant='subtitle1'>
        <FormattedMessage id='flashHeading' />
      </Typography>
      <Typography variant='body2' sx={{ mb: 1 }}><FormattedMessage id='flashTarget' values={target} /></Typography>
      {preparation.data ? (
        <>
          <Button variant='contained' startIcon={<UsbIcon />} sx={flashButtonStyles}
            onClick={() => setDialog({ status: 'confirm' })}>
            <FormattedMessage id='flashButton' />
          </Button>
          <Typography variant='body2' sx={{ mt: 1 }}><FormattedMessage id='flashPortHelp' /></Typography>
        </>
      ) : (
        <Typography role='status' variant='body2'>
          <FormattedMessage id={preparation.failed ? 'flashUnavailable' : 'flashPreparing'} />
        </Typography>
      )}
      {dialog && (
        <Dialog open onClose={dismiss} disableEscapeKeyDown={busy} aria-labelledby='usb-dialog-title'
          aria-describedby={confirming ? 'usb-flash-warning' : undefined}>
          <DialogTitle id='usb-dialog-title'><FormattedMessage id={confirming ? 'flashConfirm' : 'flashHeading'} /></DialogTitle>
          <DialogContent>
            <Typography variant='body2' sx={{ mb: 1 }}><FormattedMessage id='flashTarget' values={target} /></Typography>
            {confirming ? (
              <Typography id='usb-flash-warning'><FormattedMessage id='flashWarning' /></Typography>
            ) : (
              <Typography role={dialog.error ? 'alert' : 'status'}>
                <FormattedMessage id={dialog.status} />
              </Typography>
            )}
            {dialog.progress !== undefined && (
              <Box component='progress' max={100} value={dialog.progress} aria-valuenow={dialog.progress}
                aria-label={intl.formatMessage({ id: 'flashWriting' })}
                sx={(theme) => ({ display: 'block', width: '100%', mt: 1.5, accentColor: theme.palette.primary.main })} />
            )}
            {(confirming || dialog.status === 'flashSerialError') && (
              <Typography variant='body2' sx={{ mt: 1 }}><FormattedMessage id='flashPortHelp' /></Typography>
            )}
          </DialogContent>
          {!busy && (
            <DialogActions>
              <Button autoFocus onClick={dismiss}><FormattedMessage id={confirming ? 'flashCancel' : 'flashClose'} /></Button>
              {(confirming || retry) && (
                <Button variant='contained' sx={flashButtonStyles} onClick={choosePortAndFlash}>
                  <FormattedMessage id={confirming ? 'flashChoosePort' : 'flashRetry'} />
                </Button>
              )}
            </DialogActions>
          )}
        </Dialog>
      )}
    </Box>
  );
}
