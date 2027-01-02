package com.ztroidlabs.wifiplz;

import android.app.Activity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

// Google Play In-App Updates, "flexible" kind: Google asks, the download runs while the app stays usable,
// and a restart installs it. Google Play does all the version checks, so this works only for installs from Google Play.
// The web side is src/AppUpdate.jsx.
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private AppUpdateManager manager;
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall startCall;

    private final InstallStateUpdatedListener listener = (state) -> {
        if (state.installStatus() == InstallStatus.DOWNLOADED) notifyListeners("downloaded", new JSObject());
    };

    @Override
    public void load() {
        manager = AppUpdateManagerFactory.create(getContext());
        manager.registerListener(listener);
        // Must be registered while the activity is being created.
        launcher = getBridge().registerForActivityResult(new StartIntentSenderForResult(), (result) -> {
            if (startCall == null) return;
            JSObject ret = new JSObject();
            ret.put("accepted", result.getResultCode() == Activity.RESULT_OK);
            startCall.resolve(ret);
            startCall = null;
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (manager != null) manager.unregisterListener(listener);
    }

    // available: a newer version can be downloaded now. downloaded: it is already here and waits for a restart.
    @PluginMethod
    public void check(PluginCall call) {
        manager.getAppUpdateInfo()
            .addOnSuccessListener((info) -> {
                JSObject ret = new JSObject();
                ret.put(
                    "available",
                    info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                        info.installStatus() != InstallStatus.DOWNLOADING &&
                        info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                );
                ret.put("downloaded", info.installStatus() == InstallStatus.DOWNLOADED);
                ret.put("versionCode", info.availableVersionCode());
                call.resolve(ret);
            })
            .addOnFailureListener((e) -> call.reject("Could not check for an update."));
    }

    // Shows Google's update dialog. Resolves with the player's answer.
    @PluginMethod
    public void start(PluginCall call) {
        if (startCall != null) {
            call.reject("The update dialog is already open.");
            return;
        }
        startCall = call;
        manager.getAppUpdateInfo()
            .addOnSuccessListener((info) -> {
                boolean shown = false;
                try {
                    shown = info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE) &&
                        manager.startUpdateFlowForResult(info, launcher, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build());
                } catch (RuntimeException e) {
                    // The dialog could not open, for example because the app was just closed.
                }
                if (!shown) failStart();
            })
            .addOnFailureListener((e) -> failStart());
    }

    // Installs the downloaded update. Google Play closes the app and opens the new version.
    @PluginMethod
    public void complete(PluginCall call) {
        manager.completeUpdate()
            .addOnSuccessListener((done) -> call.resolve())
            .addOnFailureListener((e) -> call.reject("The update could not be installed."));
    }

    private void failStart() {
        if (startCall == null) return;
        startCall.reject("The update could not start.");
        startCall = null;
    }
}
