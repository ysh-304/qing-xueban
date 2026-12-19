package com.qingxueban.app.widget;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void syncSnapshot(PluginCall call) {
        String snapshot = call.getString("snapshot", "");
        if (snapshot == null || snapshot.isEmpty()) {
            call.reject("snapshot 不能为空");
            return;
        }
        WidgetStorage.saveSnapshot(getContext(), snapshot);
        WidgetStorage.refreshAllWidgets(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePending(PluginCall call) {
        JSONArray toggles = WidgetStorage.consumePendingToggles(getContext());
        String launchAction = WidgetStorage.consumeLaunchAction(getContext());

        JSArray jsToggles = new JSArray();
        for (int i = 0; i < toggles.length(); i++) {
            jsToggles.put(toggles.opt(i));
        }

        JSObject ret = new JSObject();
        ret.put("pendingToggles", jsToggles);
        if (launchAction != null && !launchAction.isEmpty()) {
            ret.put("launchAction", launchAction);
        }
        call.resolve(ret);
    }
}
