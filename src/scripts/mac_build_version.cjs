// Evaluated once per packaging run, so all macOS artifacts from it share an ID.
const [date, time] = new Date().toISOString().slice(0, -1).split('T');
const bundleVersion = date.replaceAll('-', '') + '.' + time.replaceAll(':', '');

module.exports = { mac: { bundleVersion } };
