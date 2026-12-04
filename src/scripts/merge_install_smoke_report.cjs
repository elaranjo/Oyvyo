function mergeInstallSmokeReport(smokeReport, wrapperReport) {
  return {
    ...smokeReport,
    ...wrapperReport,
    installationMethod: wrapperReport.installationMethod,
    ...(wrapperReport.error ? { installError: wrapperReport.error } : {}),
  };
}

module.exports = { mergeInstallSmokeReport };
