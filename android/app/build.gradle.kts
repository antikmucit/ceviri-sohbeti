plugins {
    id("com.android.application")
}

android {
    namespace = "com.ceviri.sohbeti"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ceviri.sohbeti"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
}

val copyWebAssets by tasks.registering(Copy::class) {
    from(rootProject.projectDir.parentFile) {
        include(
            "index.html",
            "style.css",
            "app.js",
            "sw.js",
            "manifest.webmanifest",
            "favicon.png",
            "apple-touch-icon.png"
        )
    }
    into(layout.projectDirectory.dir("src/main/assets/www"))
}

tasks.named("preBuild") {
    dependsOn(copyWebAssets)
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.mlkit:translate:17.0.3")
    implementation("com.google.mlkit:language-id:17.0.6")
}
