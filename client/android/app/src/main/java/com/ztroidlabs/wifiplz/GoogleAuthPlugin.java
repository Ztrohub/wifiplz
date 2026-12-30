package com.ztroidlabs.wifiplz;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

// Native Google sign-in for the APK. The web app calls signIn() and gets back an ID token,
// which it sends to the same /api/auth/google endpoint as the web button.
// webClientId must be the Web Client ID, so the token's audience matches the server's GOOGLE_CLIENT_ID.
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String webClientId = call.getString("webClientId");
        if (webClientId == null || webClientId.isEmpty()) {
            call.reject("Google sign-in is not configured in this app.");
            return;
        }
        GoogleSignInOptions options = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestIdToken(webClientId)
            .build();
        GoogleSignInClient client = GoogleSignIn.getClient(getActivity(), options);
        startActivityForResult(call, client.getSignInIntent(), "signInResult");
    }

    // Signs out of the Google account on this phone, so the next sign-in shows the account chooser again.
    @PluginMethod
    public void signOut(PluginCall call) {
        GoogleSignInOptions options = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).build();
        GoogleSignIn.getClient(getActivity(), options).signOut().addOnCompleteListener((task) -> call.resolve());
    }

    @ActivityCallback
    private void signInResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getData() == null) {
            call.reject("Sign-in was cancelled.");
            return;
        }
        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
        try {
            GoogleSignInAccount account = task.getResult(ApiException.class);
            String idToken = account.getIdToken();
            if (idToken == null) {
                call.reject("Google did not return an ID token. Check the Android OAuth client setup.");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("idToken", idToken);
            call.resolve(ret);
        } catch (ApiException e) {
            call.reject("Google sign-in failed (code " + e.getStatusCode() + ").");
        }
    }
}
