# The Anthropic Java SDK serializes its request and response types with Jackson.
-keep class com.anthropic.** { *; }
-keep class com.fasterxml.jackson.** { *; }
-dontwarn com.fasterxml.jackson.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.slf4j.**
-dontwarn javax.annotation.**
# Referenced by the SDK's optional pieces (structured outputs, tracing) that the app does not use.
-dontwarn com.google.auto.value.**
-dontwarn java.lang.reflect.AnnotatedParameterizedType
-dontwarn java.lang.reflect.AnnotatedType
-dontwarn io.opentelemetry.**
-dontwarn com.github.victools.**
-dontwarn io.swagger.**
-dontwarn java.beans.**
-dontwarn org.w3c.dom.**
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
# kotlinx.serialization
-keepclassmembers class com.erezlon.muse.** {
    *** Companion;
}
-keepclasseswithmembers class com.erezlon.muse.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.erezlon.muse.**$$serializer { *; }
