package com.qingxueban.app.focus;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.qingxueban.app.R;

/** 负责全屏锁屏遮罩、允许应用快捷按钮与纯数字 3×4 解锁键盘 */
public class FocusLockOverlayController {
    private static final String TAG = "FocusLockOverlay";

    public interface Listener {
        void onReturnToApp();
        void onUnlockedByPin();
        void onLaunchAllowedApp(String packageName);
    }

    private final Context ctx;
    private final WindowManager windowManager;
    private final Listener listener;

    private FrameLayout overlayRoot;
    private TextView countdownText;
    private TextView pinDisplay;
    private TextView pinError;
    private View mainPanel;
    private View pinPanel;
    private FocusGuardConfig activeConfig;
    private final StringBuilder pinInput = new StringBuilder();

    public FocusLockOverlayController(Context ctx, Listener listener) {
        this.ctx = ctx;
        this.windowManager = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
        this.listener = listener;
    }

    public boolean isShowing() {
        return overlayRoot != null;
    }

    public void updateCountdown(String remainText) {
        if (countdownText != null) {
            countdownText.setText(remainText);
        }
    }

    public boolean show(FocusGuardConfig config, String remainText) {
        if (overlayRoot != null) {
            updateCountdown(remainText);
            return true;
        }
        if (windowManager == null || !FocusGuardSystemHelper.hasOverlayPermission(ctx)) {
            Log.w(TAG, "悬浮窗服务不可用或未授悬浮窗权限");
            return false;
        }
        this.activeConfig = config;

        try {
            FrameLayout container = new FrameLayout(ctx) {
                @Override
                public boolean dispatchKeyEvent(KeyEvent event) {
                    if (event.getKeyCode() == KeyEvent.KEYCODE_BACK || event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
                        return true;
                    }
                    return super.dispatchKeyEvent(event);
                }
            };

            View content = LayoutInflater.from(ctx).inflate(R.layout.overlay_focus_lock, container, false);
            container.addView(content);

            bindViews(content, config, remainText);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.CENTER;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }

            windowManager.addView(container, params);
            overlayRoot = container;
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "弹出全屏锁屏遮罩失败", t);
            overlayRoot = null;
            return false;
        }
    }

    public void hide() {
        if (overlayRoot != null && windowManager != null) {
            try {
                windowManager.removeView(overlayRoot);
            } catch (Throwable t) {
                Log.w(TAG, "移除锁屏遮罩异常", t);
            }
        }
        overlayRoot = null;
        countdownText = null;
        pinDisplay = null;
        pinError = null;
        mainPanel = null;
        pinPanel = null;
        activeConfig = null;
    }

    private void bindViews(View content, FocusGuardConfig config, String remainText) {
        TextView tvMotto = content.findViewById(R.id.lock_motto_text);
        TextView tvTitle = content.findViewById(R.id.lock_task_title);
        countdownText = content.findViewById(R.id.lock_countdown_text);
        mainPanel = content.findViewById(R.id.lock_main_panel);
        pinPanel = content.findViewById(R.id.lock_pin_panel);
        TextView tvPinHint = content.findViewById(R.id.lock_pin_hint);
        pinDisplay = content.findViewById(R.id.lock_pin_display);
        pinError = content.findViewById(R.id.lock_pin_error);

        tvMotto.setText(config.lockMotto);
        tvTitle.setText("专注期间已锁定手机 · " + config.taskTitle);
        countdownText.setText(remainText);

        bindAllowedApps(content, config);

        if ("random".equals(config.pinMode) && !config.lockPin.isEmpty()) {
            tvPinHint.setText("请手动逐位输入本次防冲动口令：" + config.lockPin + "\n（不支持指纹与面容）");
        } else {
            tvPinHint.setText("请输入预设的 4~6 位专注锁屏密码\n（不支持指纹与面容）");
        }

        pinInput.setLength(0);
        refreshPinDisplay();

        content.findViewById(R.id.lock_btn_back_app).setOnClickListener(v -> listener.onReturnToApp());
        content.findViewById(R.id.lock_btn_open_pin).setOnClickListener(v -> {
            pinInput.setLength(0);
            pinError.setText("");
            refreshPinDisplay();
            mainPanel.setVisibility(View.GONE);
            pinPanel.setVisibility(View.VISIBLE);
        });
        content.findViewById(R.id.lock_pin_cancel).setOnClickListener(v -> {
            pinPanel.setVisibility(View.GONE);
            mainPanel.setVisibility(View.VISIBLE);
        });
        content.findViewById(R.id.lock_pin_confirm).setOnClickListener(v -> verifyPin());

        int[] digitIds = new int[]{
            R.id.pin_key_0, R.id.pin_key_1, R.id.pin_key_2, R.id.pin_key_3, R.id.pin_key_4,
            R.id.pin_key_5, R.id.pin_key_6, R.id.pin_key_7, R.id.pin_key_8, R.id.pin_key_9
        };
        for (int i = 0; i < digitIds.length; i++) {
            final String digit = String.valueOf(i);
            content.findViewById(digitIds[i]).setOnClickListener(v -> {
                if (pinInput.length() < 6) {
                    pinInput.append(digit);
                    if (pinError != null) pinError.setText("");
                    refreshPinDisplay();
                }
            });
        }
        content.findViewById(R.id.pin_key_clear).setOnClickListener(v -> {
            pinInput.setLength(0);
            if (pinError != null) pinError.setText("");
            refreshPinDisplay();
        });
        content.findViewById(R.id.pin_key_del).setOnClickListener(v -> {
            if (pinInput.length() > 0) {
                pinInput.deleteCharAt(pinInput.length() - 1);
                refreshPinDisplay();
            }
        });
    }

    private void bindAllowedApps(View content, FocusGuardConfig config) {
        View allowedSection = content.findViewById(R.id.lock_allowed_apps_section);
        LinearLayout allowedContainer = content.findViewById(R.id.lock_allowed_apps_container);
        if (allowedSection == null || allowedContainer == null) return;

        allowedContainer.removeAllViews();
        if (config.allowedPkgList.isEmpty()) {
            allowedSection.setVisibility(View.GONE);
            return;
        }
        allowedSection.setVisibility(View.VISIBLE);
        int padH = FocusGuardSystemHelper.dpToPx(ctx, 14);
        int padV = FocusGuardSystemHelper.dpToPx(ctx, 8);
        int marginR = FocusGuardSystemHelper.dpToPx(ctx, 8);
        for (int i = 0; i < config.allowedPkgList.size(); i++) {
            final String pkg = config.allowedPkgList.get(i);
            final String label = config.allowedNameList.get(i);
            TextView btn = new TextView(ctx);
            btn.setText(label);
            btn.setTextColor(Color.parseColor("#E0F2FE"));
            btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            btn.setBackgroundResource(R.drawable.focus_lock_secondary_btn);
            btn.setPadding(padH, padV, padH, padV);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            lp.setMargins(0, 0, marginR, 0);
            btn.setLayoutParams(lp);
            btn.setOnClickListener(v -> listener.onLaunchAllowedApp(pkg));
            allowedContainer.addView(btn);
        }
    }

    private void refreshPinDisplay() {
        if (pinDisplay == null) return;
        StringBuilder dots = new StringBuilder();
        for (int i = 0; i < pinInput.length(); i++) {
            dots.append('●');
        }
        pinDisplay.setText(dots.toString());
    }

    private void verifyPin() {
        if (activeConfig == null) return;
        String entered = pinInput.toString();
        if (activeConfig.lockPin.isEmpty() || activeConfig.lockPin.equals(entered)) {
            listener.onUnlockedByPin();
            return;
        }
        pinInput.setLength(0);
        refreshPinDisplay();
        if (pinError != null) {
            pinError.setText("密码错误，请重新输入（不支持指纹/面容）");
        }
        FocusGuardSystemHelper.vibratePattern(ctx, new long[]{0, 120});
    }
}
