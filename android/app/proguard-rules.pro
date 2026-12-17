# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Capacitor & WebView JS bridge keep rules
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.google.maps.android.** { *; }
-keep class com.google.android.gms.maps.GoogleMap { *; }
-keep class com.google.android.gms.maps.GoogleMap$SnapshotReadyCallback { *; }
-keep class com.google.android.gms.maps.GoogleMap$OnMapLoadedCallback { *; }
-keep class com.google.android.gms.maps.model.PointOfInterest { *; }
-keep class com.google.android.gms.maps.MapView {
    public void onResume();
    public void getMapAsync(com.google.android.gms.maps.OnMapReadyCallback);
}
-keep class com.google.android.gms.maps.OnMapReadyCallback { *; }
-keep class com.google.android.gms.maps.GoogleMap {
    public void setMinZoomPreference(float);
    public void setMaxZoomPreference(float);
    public void resetMinMaxZoomPreference();
    public void setLatLngBoundsForCameraTarget(com.google.android.gms.maps.model.LatLngBounds);
}
-keep class com.google.android.gms.maps.model.LatLng { *; }
-keep class com.google.android.gms.maps.model.LatLngBounds { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keepattributes SourceFile,LineNumberTable,*Annotation*
-dontwarn org.apache.commons.**

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
