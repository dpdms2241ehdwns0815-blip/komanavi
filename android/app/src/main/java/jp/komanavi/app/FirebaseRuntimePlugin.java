package jp.komanavi.app;

import com.google.firebase.FirebaseApp;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FirebaseRuntime")
public class FirebaseRuntimePlugin extends Plugin {
    @PluginMethod
    public void isInitialized(PluginCall call) {
        JSObject result = new JSObject();
        try {
            result.put("initialized", !FirebaseApp.getApps(getContext()).isEmpty());
        } catch (RuntimeException error) {
            result.put("initialized", false);
        }
        call.resolve(result);
    }
}
