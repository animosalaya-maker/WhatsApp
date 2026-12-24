const { withMainApplication } = require("expo/config-plugins");

/** Lets react-native-webrtc start the foreground service that Android requires for screen sharing. */
module.exports = (config) =>
  withMainApplication(config, (result) => {
    const { language, contents } = result.modResults;
    if (language !== "kt") throw new Error("with-screen-share expects a Kotlin MainApplication.");
    if (contents.includes("enableMediaProjectionService")) return result;
    const start = /super\.onCreate\(\)\n/;
    if (!start.test(contents)) throw new Error("with-screen-share could not find MainApplication.onCreate.");
    result.modResults.contents = contents.replace(start, (line) =>
      `${line}    com.oney.WebRTCModule.WebRTCModuleOptions.getInstance().enableMediaProjectionService = true\n`);
    return result;
  });
