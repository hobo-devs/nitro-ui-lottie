plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

android {
  namespace = "com.example.example"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "com.example.example"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
  }
  // Debug builds use the default debug signing config of the Android Gradle plugin
  // (~/.android/debug.keystore, created on first build). No keystore is in the repository.
  buildTypes {
    getByName("release") {
      // Caution! In production, you need to generate your own keystore file.
      // See https://developer.android.com/studio/publish/app-signing.
      signingConfig = signingConfigs.getByName("debug")
    }
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
}
