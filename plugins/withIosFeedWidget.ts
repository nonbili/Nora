import { ConfigPlugin, withDangerousMod, withEntitlementsPlist, withInfoPlist, withXcodeProject, XcodeProject } from '@expo/config-plugins'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'

const TARGET = 'NoraFeedWidget'
const PHASE = 'Embed Feed Widget'
const APP_GROUPS = 'com.apple.security.application-groups'
// From ios/: the sources stay in the repo, so editing them takes no prebuild.
const SOURCES = '../modules/nora-view/ios-widget'

const quote = (value: string) => `"${value}"`

const addWidgetTarget = (project: XcodeProject, bundleIdentifier: string) => {
  const objects = project.hash.project.objects
  // The app only waits for the widget to be built when these are there to add to.
  objects.PBXTargetDependency ??= {}
  objects.PBXContainerItemProxy ??= {}

  const app = project.getFirstTarget().uuid
  const target = project.addTarget(TARGET, 'app_extension', TARGET, bundleIdentifier)
  // addTarget calls the phase that embeds it Copy Files.
  const phases = objects.PBXCopyFilesBuildPhase
  const phase = objects.PBXNativeTarget[app].buildPhases.find(({ comment }: { comment: string }) => comment === 'Copy Files')
  phase.comment = PHASE
  phases[phase.value].name = quote(PHASE)
  phases[`${phase.value}_comment`] = PHASE

  project.addBuildPhase([`${SOURCES}/NoraFeedWidget.swift`], 'PBXSourcesBuildPhase', 'Sources', target.uuid)
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid)
  project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid)
  const group = project.addPbxGroup([`${SOURCES}/NoraFeedWidget.swift`, `${SOURCES}/Info.plist`], TARGET)
  // Written as a folder called undefined otherwise.
  delete group.pbxGroup.path
  project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup)
  return target.pbxNativeTarget
}

/** Adds the home screen widget of the feed: an app extension, which the app gives its data through an app group. */
const withIosFeedWidget: ConfigPlugin<{ appGroupId: string }> = (config, { appGroupId }) => {
  config = withEntitlementsPlist(config, (config) => {
    const groups = (config.modResults[APP_GROUPS] as string[] | undefined) ?? []
    config.modResults[APP_GROUPS] = [...new Set([...groups, appGroupId])]
    return config
  })

  config = withInfoPlist(config, (config) => {
    config.modResults.NoraAppGroupId = appGroupId
    return config
  })

  config = withDangerousMod(config, [
    'ios',
    (config) => {
      const directory = join(config.modRequest.platformProjectRoot, TARGET)
      mkdirSync(directory, { recursive: true })
      writeFileSync(
        join(directory, `${TARGET}.entitlements`),
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>${APP_GROUPS}</key>
    <array>
      <string>${appGroupId}</string>
    </array>
  </dict>
</plist>
`,
      )
      return config
    },
  ])

  return withXcodeProject(config, (config) => {
    const project = config.modResults
    const objects = project.hash.project.objects
    // Prebuild without --clean goes over a project that has it already, whose settings can be old.
    const target =
      project.pbxTargetByName(TARGET) ??
      project.pbxTargetByName(quote(TARGET)) ??
      addWidgetTarget(project, `${config.ios?.bundleIdentifier}.FeedWidget`)

    const configurations = objects.XCConfigurationList[target.buildConfigurationList].buildConfigurations
    for (const { value } of configurations) {
      const configuration = objects.XCBuildConfiguration[value]
      Object.assign(configuration.buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        CODE_SIGN_ENTITLEMENTS: quote(`${TARGET}/${TARGET}.entitlements`),
        CODE_SIGN_STYLE: 'Automatic',
        // The App Store wants the versions of the app and its extensions to be the same.
        CURRENT_PROJECT_VERSION: quote(config.ios?.buildNumber ?? '1'),
        MARKETING_VERSION: quote(config.version ?? '1.0'),
        GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: quote(`${SOURCES}/Info.plist`),
        IPHONEOS_DEPLOYMENT_TARGET: '17.0',
        NORA_APP_GROUP_ID: quote(appGroupId),
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: quote('1,2'),
        ...(configuration.name === 'Debug'
          ? { SWIFT_ACTIVE_COMPILATION_CONDITIONS: 'DEBUG', SWIFT_OPTIMIZATION_LEVEL: quote('-Onone') }
          : { SWIFT_COMPILATION_MODE: 'wholemodule' }),
      })
    }
    return config
  })
}

export default withIosFeedWidget
