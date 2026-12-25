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
        versionCode = 2
        versionName = "1.1"

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    androidResources {
        noCompress += listOf("onnx", "txt")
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
    implementation("org.jetbrains.kotlin:kotlin-stdlib:2.2.0")
    implementation(files("libs/sherpa-onnx-2.0.4.aar"))
}
