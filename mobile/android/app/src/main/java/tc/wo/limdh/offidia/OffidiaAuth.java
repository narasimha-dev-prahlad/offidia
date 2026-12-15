package tc.wo.limdh.offidia;

import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;

@CapacitorPlugin(name = "OffidiaAuth")
public class OffidiaAuth extends Plugin {
    private String serverClientId() {
        int id = getContext().getResources().getIdentifier("default_web_client_id", "string", getContext().getPackageName());
        return id == 0 ? null : getContext().getString(id);
    }

    private void resolveUser(PluginCall call, FirebaseUser user) {
        if (user == null) {
            call.reject("Google sign-in failed.");
            return;
        }
        user.getIdToken(false).addOnCompleteListener(task -> {
            JSObject out = new JSObject();
            out.put("email", user.getEmail());
            out.put("uid", user.getUid());
            if (task.isSuccessful() && task.getResult() != null) out.put("token", task.getResult().getToken());
            call.resolve(out);
        });
    }

    private String message(GetCredentialException e) {
        if (e instanceof GetCredentialCancellationException) return "Google sign-in was cancelled.";
        if (e instanceof NoCredentialException) return "No Google account is available on this device.";
        if (e instanceof GetCredentialProviderConfigurationException) return "Google sign-in is not configured yet.";
        return "Google sign-in failed.";
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String webClientId = serverClientId();
        if (webClientId == null || webClientId.isEmpty()) {
            call.reject("Google sign-in is not configured yet. Add the SHA fingerprints in Firebase and download the new google-services.json.");
            return;
        }
        GetGoogleIdOption option = new GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(webClientId)
            .build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getContext(), request, null, ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    if (!(response.getCredential() instanceof CustomCredential)
                        || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(response.getCredential().getType())) {
                        call.reject("Google sign-in did not return a Google credential.");
                        return;
                    }
                    try {
                        GoogleIdTokenCredential credential = GoogleIdTokenCredential.Companion.createFrom(response.getCredential().getData());
                        FirebaseAuth.getInstance().signInWithCredential(GoogleAuthProvider.getCredential(credential.getIdToken(), null))
                            .addOnCompleteListener(task -> {
                                if (task.isSuccessful()) resolveUser(call, task.getResult() != null ? task.getResult().getUser() : null);
                                else call.reject("Google sign-in failed.");
                            });
                    } catch (Exception e) {
                        call.reject("Google sign-in failed.");
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    call.reject(message(e));
                }
            });
    }

    @PluginMethod
    public void getIdToken(PluginCall call) {
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        JSObject out = new JSObject();
        if (user == null) {
            call.resolve(out);
            return;
        }
        out.put("email", user.getEmail());
        out.put("uid", user.getUid());
        boolean force = call.getBoolean("force", false);
        user.getIdToken(force).addOnCompleteListener(task -> {
            if (task.isSuccessful() && task.getResult() != null) out.put("token", task.getResult().getToken());
            call.resolve(out);
        });
    }

    @PluginMethod
    public void getCurrentUser(PluginCall call) {
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        JSObject out = new JSObject();
        if (user != null) {
            out.put("email", user.getEmail());
            out.put("uid", user.getUid());
        }
        call.resolve(out);
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        FirebaseAuth.getInstance().signOut();
        CredentialManager.create(getContext()).clearCredentialStateAsync(
            new ClearCredentialStateRequest(), null, ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void result) {
                    call.resolve();
                }

                @Override
                public void onError(ClearCredentialException e) {
                    call.resolve();
                }
            });
    }
}
