/* Fixed CSS RGB ground truth requires a fixed compositor output space. Set the
 * Chromium option before Electron initializes display/raster services. This
 * launcher affects only the isolated fixture process, never product defaults. */
const {spawnSync}=require('node:child_process'),path=require('node:path');
if(process.versions.electron)throw new Error('Run this fixture launcher with Node.js');
const result=spawnSync(require('electron'),['--force-color-profile=srgb',path.join(__dirname,'verify_bounded_screenshot_capture.cjs')],{env:process.env,stdio:'inherit'});
if(result.error){console.error('Capture fixture could not start:',result.error.name);process.exit(1);}
process.exit(result.status??1);
