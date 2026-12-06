const {
  withAndroidManifest,
  withDangerousMod,
  withGradleProperties,
} = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const TV_PROGUARD_MARKER = '# NourPlay Android TV / Media3 / WebView keep rules';
const TV_PROGUARD_RULES = `
${TV_PROGUARD_MARKER}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**
-keep class com.bumptech.glide.** { *; }
-dontwarn com.bumptech.glide.**
`;

/**
 * Expo Config Plugin to add Android TV / Google TV support and release optimizations:
 * 1. Leanback & Touchscreen non-required features
 * 2. LEANBACK_LAUNCHER category, hardwareAccelerated, and landscape-safe configChanges on MainActivity
 * 3. android:banner attribute on <application> + copies 320x180 banner to drawable/tv_banner.png
 * 4. Enables R8 minification & resource shrinking in gradle.properties + ProGuard keep rules
 */
function withAndroidTV(config, options = {}) {
  const bannerSource = options.banner || './assets/tv-banner.png';

  // 1. Update AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const app = manifest.application?.[0];

    if (!app) return modConfig;

    // Set banner attribute & hardware acceleration on application
    app.$['android:banner'] = '@drawable/tv_banner';
    app.$['android:hardwareAccelerated'] = 'true';

    // Ensure uses-feature list exists
    if (!manifest['uses-feature']) {
      manifest['uses-feature'] = [];
    }

    const featuresToAdd = [
      { name: 'android.software.leanback', required: 'false' },
      { name: 'android.hardware.touchscreen', required: 'false' },
      { name: 'android.hardware.faketouch', required: 'false' },
      { name: 'android.hardware.telephony', required: 'false' },
      { name: 'android.hardware.camera', required: 'false' },
      { name: 'android.hardware.camera.autofocus', required: 'false' },
      { name: 'android.hardware.microphone', required: 'false' },
    ];

    for (const feat of featuresToAdd) {
      const existing = manifest['uses-feature'].find(
        (f) => f.$ && f.$['android:name'] === feat.name
      );
      if (existing) {
        existing.$['android:required'] = feat.required;
      } else {
        manifest['uses-feature'].push({
          $: {
            'android:name': feat.name,
            'android:required': feat.required,
          },
        });
      }
    }

    // Configure MainActivity for Leanback launcher, landscape TV, and safe configChanges
    const activities = app.activity || [];
    const mainActivity = activities.find((a) => {
      const name = a.$?.['android:name'];
      return name === '.MainActivity' || name?.endsWith('.MainActivity');
    });

    if (mainActivity) {
      mainActivity.$['android:hardwareAccelerated'] = 'true';
      mainActivity.$['android:screenOrientation'] = 'unspecified';
      mainActivity.$['android:configChanges'] =
        'keyboard|keyboardHidden|navigation|orientation|screenSize|screenLayout|smallestScreenSize|uiMode';

      if (!mainActivity['intent-filter']) {
        mainActivity['intent-filter'] = [];
      }

      let hasLeanbackCategory = false;
      for (const filter of mainActivity['intent-filter']) {
        const categories = filter.category || [];
        if (categories.some((c) => c.$?.['android:name'] === 'android.intent.category.LEANBACK_LAUNCHER')) {
          hasLeanbackCategory = true;
          break;
        }
      }

      if (!hasLeanbackCategory) {
        const mainFilter = mainActivity['intent-filter'].find((filter) => {
          const actions = filter.action || [];
          return actions.some((a) => a.$?.['android:name'] === 'android.intent.action.MAIN');
        });

        if (mainFilter) {
          if (!mainFilter.category) mainFilter.category = [];
          mainFilter.category.push({
            $: { 'android:name': 'android.intent.category.LEANBACK_LAUNCHER' },
          });
        } else {
          mainActivity['intent-filter'].push({
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [
              { $: { 'android:name': 'android.intent.category.LAUNCHER' } },
              { $: { 'android:name': 'android.intent.category.LEANBACK_LAUNCHER' } },
            ],
          });
        }
      }
    }

    return modConfig;
  });

  // 2. Enable R8 minification & resource shrinking in release builds
  config = withGradleProperties(config, (modConfig) => {
    const props = [
      { key: 'android.enableMinifyInReleaseBuilds', value: 'true' },
      { key: 'android.enableShrinkResourcesInReleaseBuilds', value: 'true' },
      { key: 'android.enableProguardInReleaseBuilds', value: 'true' },
    ];

    for (const prop of props) {
      const existing = modConfig.modResults.find(
        (item) => item.type === 'property' && item.key === prop.key
      );
      if (existing) {
        existing.value = prop.value;
      } else {
        modConfig.modResults.push({
          type: 'property',
          key: prop.key,
          value: prop.value,
        });
      }
    }

    return modConfig;
  });

  // 3. Copy the banner file and ensure ProGuard keep rules
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const srcPath = path.resolve(projectRoot, bannerSource);
      const resDir = path.resolve(
        projectRoot,
        'android',
        'app',
        'src',
        'main',
        'res',
        'drawable'
      );

      if (fs.existsSync(srcPath)) {
        fs.mkdirSync(resDir, { recursive: true });
        const destPath = path.join(resDir, 'tv_banner.png');
        fs.copyFileSync(srcPath, destPath);
      }

      const proguardPath = path.resolve(projectRoot, 'android', 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(TV_PROGUARD_MARKER)) {
          fs.appendFileSync(proguardPath, TV_PROGUARD_RULES, 'utf8');
        }
      }

      return modConfig;
    },
  ]);

  return config;
}

module.exports = withAndroidTV;
