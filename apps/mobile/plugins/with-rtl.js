const { withMainApplication } = require("expo/config-plugins");

// The app is Arabic. expo-localization only stores the direction, so on a phone set to
// another language the very first start would still be laid out from the left.
module.exports = config => withMainApplication(config, config => {
  const { contents } = config.modResults;
  const start = "    super.onCreate()\n";
  if (contents.split(start).length !== 2) throw new Error("with-rtl: MainApplication.onCreate was not found.");
  config.modResults.contents = contents.replace(start, `${start}    com.facebook.react.modules.i18nmanager.I18nUtil.instance.run {\n      allowRTL(this@MainApplication, true)\n      forceRTL(this@MainApplication, true)\n    }\n`);
  return config;
});
