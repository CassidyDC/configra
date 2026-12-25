/**
 * A minimal Xcode project for a macOS app, whose sources are every file in the `App/` directory.
 */

const pbxproj = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 77;
	objects = {
		A10000000000000000000001 /* App.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = App.app; sourceTree = BUILT_PRODUCTS_DIR; };
		A10000000000000000000002 /* App */ = {isa = PBXFileSystemSynchronizedRootGroup; path = App; sourceTree = "<group>"; };
		A10000000000000000000003 = {isa = PBXGroup; children = (A10000000000000000000002, A10000000000000000000004, ); sourceTree = "<group>"; };
		A10000000000000000000004 /* Products */ = {isa = PBXGroup; children = (A10000000000000000000001, ); name = Products; sourceTree = "<group>"; };
		A10000000000000000000005 /* Sources */ = {isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (); runOnlyForDeploymentPostprocessing = 0; };
		A10000000000000000000006 /* App */ = {isa = PBXNativeTarget; buildConfigurationList = A10000000000000000000008; buildPhases = (A10000000000000000000005, ); buildRules = (); dependencies = (); fileSystemSynchronizedGroups = (A10000000000000000000002, ); name = App; productName = App; productReference = A10000000000000000000001; productType = "com.apple.product-type.application"; };
		A10000000000000000000007 /* Project object */ = {isa = PBXProject; attributes = {LastUpgradeCheck = 1600; }; buildConfigurationList = A10000000000000000000009; developmentRegion = en; hasScannedForEncodings = 0; knownRegions = (en, Base, ); mainGroup = A10000000000000000000003; preferredProjectObjectVersion = 77; productRefGroup = A10000000000000000000004; projectDirPath = ""; projectRoot = ""; targets = (A10000000000000000000006, ); };
		A10000000000000000000008 = {isa = XCConfigurationList; buildConfigurations = (A1000000000000000000000A, ); defaultConfigurationIsVisible = 0; defaultConfigurationName = Debug; };
		A10000000000000000000009 = {isa = XCConfigurationList; buildConfigurations = (A1000000000000000000000B, ); defaultConfigurationIsVisible = 0; defaultConfigurationName = Debug; };
		A1000000000000000000000A /* Debug */ = {isa = XCBuildConfiguration; buildSettings = {CODE_SIGN_STYLE = Automatic; DEVELOPMENT_TEAM = ABCDE12345; GENERATE_INFOPLIST_FILE = YES; PRODUCT_BUNDLE_IDENTIFIER = com.example.App; PRODUCT_NAME = "$(TARGET_NAME)"; SWIFT_VERSION = 5.0; }; name = Debug; };
		A1000000000000000000000B /* Debug */ = {isa = XCBuildConfiguration; buildSettings = {MACOSX_DEPLOYMENT_TARGET = 14.0; ONLY_ACTIVE_ARCH = YES; SDKROOT = macosx; }; name = Debug; };
	};
	rootObject = A10000000000000000000007 /* Project object */;
}
`;

const reference = `<BuildableReference BuildableIdentifier = "primary" BlueprintIdentifier = "A10000000000000000000006" BuildableName = "App.app" BlueprintName = "App" ReferencedContainer = "container:App.xcodeproj"></BuildableReference>`;

const scheme = `<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "1600" version = "1.7">
   <BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">${reference}</BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
</Scheme>
`;

/** The app, with one Swift file that passes every check, and files that Xcode writes in its own style. */
export const macosApp = {
  "App.xcodeproj/project.pbxproj": pbxproj,
  "App.xcodeproj/xcshareddata/xcschemes/Example App.xcscheme": scheme,
  "App/AppMain.swift":
    'import SwiftUI\n\n@main\nstruct AppMain: App {\n    var body: some Scene {\n        WindowGroup {\n            Text("Hello")\n        }\n    }\n}\n',
  "App/Assets.xcassets/Contents.json": '{\n  "info" : {\n    "author" : "xcode",\n    "version" : 1\n  }\n}\n',
  "App/Localizable.xcstrings": '{\n  "sourceLanguage" : "en",\n  "strings" : {\n\n  },\n  "version" : "1.0"\n}',
};
