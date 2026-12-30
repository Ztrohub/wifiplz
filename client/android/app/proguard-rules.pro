# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ---- WifiPlz release rules (Capacitor, plugins, Google sign-in, AdMob) ----
# Keep readable stack traces in Play Console: line numbers stay, source file names are hidden.
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod,JavascriptInterface
-renamesourcefileattribute SourceFile

# Capacitor core and plugins are found and called by name through reflection and annotations.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public *;
    @com.getcapacitor.annotation.ActivityCallback *;
    @android.webkit.JavascriptInterface *;
}
-keep class com.getcapacitor.community.** { *; }

# Our own classes: MainActivity and the GoogleAuth plugin.
-keep class com.ztroidlabs.wifiplz.** { *; }

# Google sign-in and AdMob SDK.
-keep class com.google.android.gms.** { *; }
-keep class com.google.ads.** { *; }
-dontwarn com.google.android.gms.**
-dontwarn com.google.ads.**
