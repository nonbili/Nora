import 'ts-node/register'

import { ExpoConfig } from 'expo/config'
import { version, versionCode, buildNumber } from './package.json'

// Shared by the app with its share extension and its widget.
const appGroupId = 'group.g.jp.nonbili.nora'

const intentFilters = [
  // Note: do not add a host-less http/https filter here. It makes Android
  // classify Nora as a browser app, which removes the per-domain "Open by
  // default" link handling below.
  {
    autoVerify: false,
    action: 'VIEW',
    data: [
      'bsky.app',
      'm.facebook.com',
      'www.facebook.com',
      'www.linkedin.com',
      'www.instagram.com',
      'pinterest.com',
      'www.pinterest.com',
      // Country subdomains (jp., de., ...); Android matches a leading wildcard.
      '*.pinterest.com',
      'pin.it',
      'www.reddit.com',
      'www.threads.com',
      'www.tiktok.com',
      'www.tumblr.com',
      'm.vk.com',
      'x.com',
      'xueqiu.com',
      'www.xueqiu.com',
    ].map((host) => ({ scheme: 'https', host })),
    category: ['BROWSABLE', 'DEFAULT'],
  },
]

module.exports = ({ config }: { config: ExpoConfig }) => {
  return {
    name: 'Nora',
    slug: 'nora',
    version,
    icon: './assets/images/icon.png',
    scheme: 'nora',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'jp.nonbili.nora',
      buildNumber,
      infoPlist: {
        NSMicrophoneUsageDescription: 'Allow $(PRODUCT_NAME) to use the microphone.',
        NSPhotoLibraryAddUsageDescription: 'Allow $(PRODUCT_NAME) to save photos to your library.',
      },
    },
    android: {
      versionCode,
      permissions: ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'POST_NOTIFICATIONS'],
      adaptiveIcon: {
        foregroundImage: './assets/images/adaptive-icon.png',
        monochromeImage: './assets/images/monochrome-icon.png',
        backgroundColor: '#ffffff',
      },
      predictiveBackGestureEnabled: false,
      package: 'jp.nonbili.nora',
      intentFilters,
    },
    web: {
      bundler: 'metro',
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      [
        'expo-build-properties',
        {
          android: {
            usesCleartextTraffic: true,
            // Android 10: before it, saving to Downloads takes a storage permission.
            minSdkVersion: 29,
            // Build only the ARM ABIs that real devices use; x86/x86_64 are
            // emulator-only and dropping them cuts CI time and disk (see the
            // matching abiCodes in plugins/withAndroidPlugin.ts).
            buildArchs: ['armeabi-v7a', 'arm64-v8a'],
            // Run R8 on release builds: without it Play Console reports ~0%
            // shrinking/obfuscation and flags the app as unoptimized.
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            // Room 2.5 and WorkManager 2.9 keep these classes but omit the
            // constructors they call reflectively. R8 strips them in release builds.
            extraProguardRules: [
              '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
              '-keep class * extends androidx.work.InputMerger { <init>(); }',
            ].join('\n'),
          },
          ios: {
            deploymentTarget: '17.0',
          },
        },
      ],
      './plugins/withAndroidPlugin.ts',
      './plugins/withAndroidBackupRules.ts',
      './plugins/withIosPlugin.ts',
      ['./plugins/withIosFeedWidget.ts', { appGroupId }],
      'expo-router',
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#f9fafb',
          dark: {
            image: './assets/images/splash-icon.png',
            backgroundColor: '#27272a',
          },
        },
      ],
      'expo-asset',
      'expo-font',
      'expo-status-bar',
      'expo-image',
      [
        'expo-localization',
        {
          supportedLocales: [
            'ar',
            'de',
            'el',
            'en',
            'es',
            'et',
            'fa',
            'fr',
            'hu',
            'id',
            'it',
            'ja',
            'ko',
            'lv',
            'nl',
            'pl',
            'pt',
            'pt-BR',
            'ru',
            'sv',
            'th',
            'tr',
            'uk',
            'vi',
            'zh-Hans',
            'zh-Hant',
          ],
        },
      ],
      [
        'expo-sharing',
        {
          ios: {
            enabled: true,
            extensionBundleIdentifier: 'jp.nonbili.nora.ShareExtension',
            appGroupId,
            activationRule: {
              supportsWebUrlWithMaxCount: 1,
              supportsFileWithMaxCount: 1,
              supportsText: true,
            },
          },
          android: {
            enabled: true,
            singleShareMimeTypes: ['text/*', '*/*'],
          },
        },
      ],
      'expo-web-browser',
      'expo-notifications',
      'expo-background-task',
      'expo-video',
    ],
    experiments: {
      typedRoutes: true,
    },
  }
}
