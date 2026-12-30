package com.aether.assistant;

import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.text.method.ScrollingMovementMethod;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class FloatingOverlayService extends Service {
    public static final String ACTION_SHOW_EXPANDED = "com.aether.assistant.ACTION_SHOW_EXPANDED";
    public static final String ACTION_SHOW_BUBBLE = "com.aether.assistant.ACTION_SHOW_BUBBLE";

    private static final float CARD_ALPHA_IDLE = 0.86f;
    private static final float CARD_ALPHA_ACTIVE = 0.99f;
    private static final long IDLE_FADE_DELAY_MS = 4500L;

    private static final int BASE_FLAGS =
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
                    | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;

    private static volatile FloatingOverlayService instance;
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());

    private WindowManager windowManager;
    private InputMethodManager imm;
    private WindowManager.LayoutParams params;
    private FrameLayout rootContainer;
    private LinearLayout expandedCard;
    private LinearLayout idleBox;
    private LinearLayout activeBox;
    private GradientDrawable expandedCardBg;
    private FrameLayout miniBubble;
    private GradientDrawable bubbleBackground;

    private TextView idlePromptView;
    private TextView idleAnswerView;
    private TextView modelView;
    private TextView promptView;
    private TextView answerView;
    private TextView youLabel;
    private TextView aiLabel;
    private TextView notesBtn;
    private TextView collapseBtn;
    private TextView openBtn;
    private TextView closeBtn;
    private View statusDot;
    private EditText promptInput;
    private TextView sendBtn;

    private boolean isRu() {
        return MainActivity.isRussian();
    }

    private boolean isCollapsed = false;
    private boolean isFocusedForInput = false;
    private boolean isHovered = false;
    private boolean controlsRevealed = false;
    private int screenWidth = 1080;
    private int screenHeight = 1920;
    private int lastExpandedX = -1;
    private int lastExpandedY = 120;
    private int lastBubbleX = 0;
    private int lastBubbleY = 300;

    private final Runnable fadeToIdleRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isHovered && !isFocusedForInput) {
                setCardEngaged(false);
            }
        }
    };

    public static void refreshIfRunning() {
        final FloatingOverlayService svc = instance;
        if (svc == null) {
            return;
        }
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                FloatingOverlayService current = instance;
                if (current != null) {
                    current.applyLatestContent();
                }
            }
        });
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        instance = this;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (windowManager == null) {
            stopSelf();
            return;
        }

        readScreenSize();
        lastExpandedY = Math.max(dp(42), dp(52));
        lastBubbleX = screenWidth - dp(48) - dp(10);
        lastBubbleY = Math.max(dp(120), (screenHeight / 2) - dp(24));

        buildOverlayViews();
        attachOverlayWindow();
        applyLatestContent();
        setCardEngaged(false);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_SHOW_BUBBLE.equals(intent.getAction())) {
            setCollapsed(true);
        } else if (intent != null && ACTION_SHOW_EXPANDED.equals(intent.getAction())) {
            setCollapsed(false);
        }
        applyLatestContent();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        mainHandler.removeCallbacks(fadeToIdleRunnable);
        hideKeyboardAndUnfocus();
        if (instance == this) {
            instance = null;
        }
        if (windowManager != null && rootContainer != null) {
            try {
                windowManager.removeView(rootContainer);
            } catch (Exception ignored) {
            }
            rootContainer = null;
        }
    }

    private void readScreenSize() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        screenWidth = dm.widthPixels;
        screenHeight = dm.heightPixels;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }

    private int getCompactCardWidth() {
        return Math.min(dp(336), Math.max(dp(250), screenWidth - dp(32)));
    }

    private void setCardEngaged(boolean engaged) {
        if (expandedCard == null) {
            return;
        }
        controlsRevealed = engaged;
        float targetAlpha = engaged ? CARD_ALPHA_ACTIVE : CARD_ALPHA_IDLE;
        expandedCard.animate().alpha(targetAlpha).setDuration(180).start();
        if (expandedCardBg != null) {
            expandedCardBg.setColor(Color.parseColor(engaged ? "#EB222429" : "#94222429"));
            expandedCardBg.setStroke(dp(1), Color.parseColor(engaged ? "#3DFFFFFF" : "#26FFFFFF"));
        }
        if (idleBox != null) {
            idleBox.setVisibility(engaged ? View.GONE : View.VISIBLE);
        }
        if (activeBox != null) {
            activeBox.setVisibility(engaged ? View.VISIBLE : View.GONE);
        }
        if (engaged) {
            expandedCard.setPadding(dp(12), dp(8), dp(12), dp(9));
        } else {
            expandedCard.setPadding(dp(14), dp(8), dp(14), dp(8));
        }
    }

    private void pulseEngaged() {
        mainHandler.removeCallbacks(fadeToIdleRunnable);
        setCardEngaged(true);
        if (!isHovered && !isFocusedForInput) {
            mainHandler.postDelayed(fadeToIdleRunnable, IDLE_FADE_DELAY_MS);
        }
    }

    private void buildOverlayViews() {
        rootContainer = new FrameLayout(this);
        rootContainer.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (event.getAction() == MotionEvent.ACTION_OUTSIDE) {
                    if (isFocusedForInput) {
                        hideKeyboardAndUnfocus();
                    } else if (controlsRevealed && !isHovered) {
                        mainHandler.removeCallbacks(fadeToIdleRunnable);
                        setCardEngaged(false);
                    }
                } else if (event.getAction() == MotionEvent.ACTION_DOWN) {
                    pulseEngaged();
                }
                return false;
            }
        });
        rootContainer.setOnHoverListener(new View.OnHoverListener() {
            @Override
            public boolean onHover(View v, MotionEvent event) {
                int action = event.getAction();
                if (action == MotionEvent.ACTION_HOVER_ENTER || action == MotionEvent.ACTION_HOVER_MOVE) {
                    isHovered = true;
                    mainHandler.removeCallbacks(fadeToIdleRunnable);
                    setCardEngaged(true);
                } else if (action == MotionEvent.ACTION_HOVER_EXIT) {
                    isHovered = false;
                    if (!isFocusedForInput) {
                        mainHandler.removeCallbacks(fadeToIdleRunnable);
                        setCardEngaged(false);
                    }
                }
                return false;
            }
        });

        expandedCard = buildExpandedCard();
        miniBubble = buildMiniBubble();

        rootContainer.addView(expandedCard, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        rootContainer.addView(miniBubble, new FrameLayout.LayoutParams(
                dp(48),
                dp(48)
        ));
        miniBubble.setVisibility(View.GONE);
    }

    private LinearLayout buildExpandedCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(14), dp(7), dp(14), dp(7));
        card.setAlpha(CARD_ALPHA_IDLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            card.setElevation(dp(8));
        }

        expandedCardBg = new GradientDrawable();
        expandedCardBg.setShape(GradientDrawable.RECTANGLE);
        expandedCardBg.setCornerRadius(dp(20));
        expandedCardBg.setColor(Color.parseColor("#94222429"));
        expandedCardBg.setStroke(dp(1), Color.parseColor("#26FFFFFF"));
        card.setBackground(expandedCardBg);

        // Minimalist Idle Dock Pill: Drag to move, tap to reveal controls + input
        idleBox = new LinearLayout(this);
        idleBox.setOrientation(LinearLayout.VERTICAL);
        idleBox.setGravity(Gravity.CENTER_HORIZONTAL);
        idleBox.setOnTouchListener(new View.OnTouchListener() {
            private int startX;
            private int startY;
            private float touchStartX;
            private float touchStartY;
            private boolean dragged;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (params == null || windowManager == null || isCollapsed) {
                    return false;
                }
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = params.x;
                        startY = params.y;
                        touchStartX = event.getRawX();
                        touchStartY = event.getRawY();
                        dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - touchStartX;
                        float dy = event.getRawY() - touchStartY;
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) {
                            dragged = true;
                        }
                        if (dragged) {
                            readScreenSize();
                            int cardW = getCompactCardWidth();
                            int maxX = Math.max(dp(8), screenWidth - cardW - dp(8));
                            int maxY = Math.max(dp(28), screenHeight - dp(100));
                            params.x = clamp(startX + Math.round(dx), dp(8), maxX);
                            params.y = clamp(startY + Math.round(dy), dp(24), maxY);
                            lastExpandedX = params.x;
                            lastExpandedY = params.y;
                            try {
                                windowManager.updateViewLayout(rootContainer, params);
                            } catch (Exception ignored) {
                            }
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!dragged) {
                            pulseEngaged();
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });

        idlePromptView = new TextView(this);
        idlePromptView.setTextColor(Color.parseColor("#CCFFFFFF"));
        idlePromptView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        idlePromptView.setGravity(Gravity.CENTER_HORIZONTAL);
        idlePromptView.setMaxLines(1);
        idlePromptView.setEllipsize(TextUtils.TruncateAt.END);
        idleBox.addView(idlePromptView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        idleAnswerView = new TextView(this);
        idleAnswerView.setTextColor(Color.WHITE);
        idleAnswerView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        idleAnswerView.setTypeface(Typeface.DEFAULT_BOLD);
        idleAnswerView.setGravity(Gravity.CENTER_HORIZONTAL);
        idleAnswerView.setMaxLines(1);
        idleAnswerView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams idleAnsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        idleAnsLp.topMargin = dp(1);
        idleBox.addView(idleAnswerView, idleAnsLp);
        card.addView(idleBox, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // Expanded Container (Revealed on Hover / Tap / Focus)
        activeBox = new LinearLayout(this);
        activeBox.setOrientation(LinearLayout.VERTICAL);
        activeBox.setVisibility(View.GONE);

        // Subtle luminous top hairline pill
        View handle = new View(this);
        GradientDrawable handleBg = new GradientDrawable();
        handleBg.setShape(GradientDrawable.RECTANGLE);
        handleBg.setCornerRadius(dp(2));
        handleBg.setColor(Color.parseColor("#AAFFFFFF"));
        handle.setBackground(handleBg);
        LinearLayout.LayoutParams handleLp = new LinearLayout.LayoutParams(dp(44), dp(2));
        handleLp.gravity = Gravity.CENTER_HORIZONTAL;
        handleLp.bottomMargin = dp(6);
        activeBox.addView(handle, handleLp);

        // Compact header bar
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView emblem = new TextView(this);
        emblem.setText("A");
        emblem.setTextColor(Color.parseColor("#0B0C10"));
        emblem.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        emblem.setTypeface(Typeface.DEFAULT_BOLD);
        emblem.setGravity(Gravity.CENTER);
        GradientDrawable emblemBg = new GradientDrawable();
        emblemBg.setShape(GradientDrawable.OVAL);
        emblemBg.setColor(Color.WHITE);
        emblem.setBackground(emblemBg);
        LinearLayout.LayoutParams emblemLp = new LinearLayout.LayoutParams(dp(18), dp(18));
        emblemLp.rightMargin = dp(6);
        header.addView(emblem, emblemLp);

        LinearLayout titleWrap = new LinearLayout(this);
        titleWrap.setOrientation(LinearLayout.HORIZONTAL);
        titleWrap.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams titleWrapLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        header.addView(titleWrap, titleWrapLp);

        TextView titleView = new TextView(this);
        titleView.setText("Aether");
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleWrap.addView(titleView);

        statusDot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.WHITE);
        statusDot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(5), dp(5));
        dotLp.leftMargin = dp(5);
        statusDot.setVisibility(View.GONE);
        titleWrap.addView(statusDot, dotLp);

        modelView = new TextView(this);
        modelView.setText("v0.4.500");
        modelView.setTextColor(Color.parseColor("#99FFFFFF"));
        modelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        modelView.setSingleLine(true);
        modelView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams modelLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        modelLp.leftMargin = dp(6);
        titleWrap.addView(modelView, modelLp);

        notesBtn = makeIconButton("✎");
        notesBtn.setContentDescription(isRu() ? "Отправить в Заметки" : "Send to Notes");
        notesBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pulseEngaged();
                String promptText = MainActivity.latestPrompt == null ? "" : MainActivity.latestPrompt.trim();
                String answerText = MainActivity.latestAnswer == null ? "" : MainActivity.latestAnswer.trim();
                if (answerText.isEmpty() || "Thinking...".equals(answerText) || "Думаю...".equals(answerText)) {
                    return;
                }
                hideKeyboardAndUnfocus();
                String title = promptText.isEmpty() ? (isRu() ? "Заметка Aether" : "Aether Note") : promptText;
                String body = promptText.isEmpty() ? answerText : promptText + "\n\n" + answerText;
                MainActivity.shareToNotes(FloatingOverlayService.this, title, body);
            }
        });
        LinearLayout.LayoutParams notesLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        notesLp.leftMargin = dp(3);
        header.addView(notesBtn, notesLp);

        collapseBtn = makeIconButton("—");
        collapseBtn.setContentDescription(isRu() ? "Свернуть в значок" : "Collapse to bubble");
        collapseBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                hideKeyboardAndUnfocus();
                setCollapsed(true);
            }
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        btnLp.leftMargin = dp(3);
        header.addView(collapseBtn, btnLp);

        openBtn = makeIconButton("↗");
        openBtn.setContentDescription(isRu() ? "Открыть Aether" : "Open Aether");
        openBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openMainApp();
            }
        });
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        openLp.leftMargin = dp(3);
        header.addView(openBtn, openLp);

        closeBtn = makeIconButton("×");
        closeBtn.setContentDescription(isRu() ? "Закрыть панель" : "Close overlay");
        closeBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                hideKeyboardAndUnfocus();
                stopSelf();
            }
        });
        LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        closeLp.leftMargin = dp(3);
        header.addView(closeBtn, closeLp);

        activeBox.addView(header);

        View divider = new View(this);
        divider.setBackgroundColor(Color.parseColor("#24FFFFFF"));
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        divLp.topMargin = dp(6);
        divLp.bottomMargin = dp(5);
        activeBox.addView(divider, divLp);

        // User request row
        LinearLayout youRow = new LinearLayout(this);
        youRow.setOrientation(LinearLayout.HORIZONTAL);
        youRow.setGravity(Gravity.TOP);

        youLabel = new TextView(this);
        youLabel.setText(isRu() ? "Вы" : "You");
        youLabel.setTextColor(Color.parseColor("#99FFFFFF"));
        youLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        youLabel.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams youLabelLp = new LinearLayout.LayoutParams(dp(42), ViewGroup.LayoutParams.WRAP_CONTENT);
        youRow.addView(youLabel, youLabelLp);

        promptView = new TextView(this);
        promptView.setTextColor(Color.parseColor("#CCFFFFFF"));
        promptView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        promptView.setMaxLines(1);
        promptView.setEllipsize(TextUtils.TruncateAt.END);
        youRow.addView(promptView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout.LayoutParams youRowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        youRowLp.bottomMargin = dp(3);
        activeBox.addView(youRow, youRowLp);

        // AI answer row
        LinearLayout aiRow = new LinearLayout(this);
        aiRow.setOrientation(LinearLayout.HORIZONTAL);
        aiRow.setGravity(Gravity.TOP);

        aiLabel = new TextView(this);
        aiLabel.setText("Aether");
        aiLabel.setTextColor(Color.WHITE);
        aiLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        aiLabel.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams aiLabelLp = new LinearLayout.LayoutParams(dp(42), ViewGroup.LayoutParams.WRAP_CONTENT);
        aiRow.addView(aiLabel, aiLabelLp);

        answerView = new TextView(this);
        answerView.setTextColor(Color.WHITE);
        answerView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        answerView.setLineSpacing(dp(2), 1.1f);
        answerView.setMaxLines(3);
        answerView.setVerticalScrollBarEnabled(true);
        answerView.setMovementMethod(new ScrollingMovementMethod());
        answerView.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pulseEngaged();
            }
        });
        aiRow.addView(answerView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout.LayoutParams aiRowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        aiRowLp.bottomMargin = dp(7);
        activeBox.addView(aiRow, aiRowLp);

        // Compact typing row
        LinearLayout inputRow = new LinearLayout(this);
        inputRow.setOrientation(LinearLayout.HORIZONTAL);
        inputRow.setGravity(Gravity.CENTER_VERTICAL);
        inputRow.setMinimumHeight(dp(34));
        inputRow.setPadding(dp(10), dp(2), dp(4), dp(2));

        GradientDrawable inputRowBg = new GradientDrawable();
        inputRowBg.setShape(GradientDrawable.RECTANGLE);
        inputRowBg.setCornerRadius(dp(17));
        inputRowBg.setColor(Color.parseColor("#1AFFFFFF"));
        inputRowBg.setStroke(dp(1), Color.parseColor("#30FFFFFF"));
        inputRow.setBackground(inputRowBg);

        promptInput = new EditText(this);
        promptInput.setHint(isRu() ? "Спросить Aether..." : "Ask Aether...");
        promptInput.setHintTextColor(Color.parseColor("#88FFFFFF"));
        promptInput.setTextColor(Color.WHITE);
        promptInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        promptInput.setBackground(null);
        promptInput.setSingleLine(true);
        promptInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        promptInput.setImeOptions(EditorInfo.IME_ACTION_SEND);
        promptInput.setPadding(dp(2), dp(4), dp(6), dp(4));
        promptInput.setFocusable(true);
        promptInput.setFocusableInTouchMode(true);
        promptInput.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (event.getAction() == MotionEvent.ACTION_DOWN) {
                    focusForTyping();
                }
                return false;
            }
        });
        promptInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_SEND
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    submitTypedPrompt();
                    return true;
                }
                return false;
            }
        });
        inputRow.addView(promptInput, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        sendBtn = new TextView(this);
        sendBtn.setText("↑");
        sendBtn.setTextColor(Color.parseColor("#0B0C10"));
        sendBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        sendBtn.setTypeface(Typeface.DEFAULT_BOLD);
        sendBtn.setGravity(Gravity.CENTER);
        GradientDrawable sendBg = new GradientDrawable();
        sendBg.setShape(GradientDrawable.OVAL);
        sendBg.setColor(Color.WHITE);
        sendBtn.setBackground(sendBg);
        sendBtn.setContentDescription("Send");
        sendBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                submitTypedPrompt();
            }
        });
        inputRow.addView(sendBtn, new LinearLayout.LayoutParams(dp(26), dp(26)));

        activeBox.addView(inputRow, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        card.addView(activeBox, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // Drag card freely from header or top handle
        View.OnTouchListener cardDragListener = new View.OnTouchListener() {
            private int startX;
            private int startY;
            private float touchStartX;
            private float touchStartY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (params == null || windowManager == null || isCollapsed) {
                    return false;
                }
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        pulseEngaged();
                        startX = params.x;
                        startY = params.y;
                        touchStartX = event.getRawX();
                        touchStartY = event.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        readScreenSize();
                        int cardW = getCompactCardWidth();
                        int nextX = startX + Math.round(event.getRawX() - touchStartX);
                        int nextY = startY + Math.round(event.getRawY() - touchStartY);
                        int maxX = Math.max(dp(8), screenWidth - cardW - dp(8));
                        int maxY = Math.max(dp(28), screenHeight - dp(150));
                        params.x = clamp(nextX, dp(8), maxX);
                        params.y = clamp(nextY, dp(24), maxY);
                        lastExpandedX = params.x;
                        lastExpandedY = params.y;
                        try {
                            windowManager.updateViewLayout(rootContainer, params);
                        } catch (Exception ignored) {
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        pulseEngaged();
                        return true;
                    default:
                        return false;
                }
            }
        };
        header.setOnTouchListener(cardDragListener);
        handle.setOnTouchListener(cardDragListener);

        return card;
    }

    private void focusForTyping() {
        if (windowManager == null || params == null || rootContainer == null || promptInput == null) {
            return;
        }
        readScreenSize();
        isFocusedForInput = true;
        mainHandler.removeCallbacks(fadeToIdleRunnable);
        setCardEngaged(true);
        params.flags = BASE_FLAGS;
        int safeTypingY = Math.max(dp(40), (screenHeight / 2) - dp(190));
        if (params.y > safeTypingY) {
            params.y = safeTypingY;
            lastExpandedY = params.y;
        }
        try {
            windowManager.updateViewLayout(rootContainer, params);
        } catch (Exception ignored) {
        }
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (promptInput == null) {
                    return;
                }
                promptInput.requestFocus();
                if (imm != null) {
                    imm.showSoftInput(promptInput, InputMethodManager.SHOW_IMPLICIT);
                }
            }
        });
    }

    private void hideKeyboardAndUnfocus() {
        if (promptInput != null) {
            if (imm != null) {
                imm.hideSoftInputFromWindow(promptInput.getWindowToken(), 0);
            }
            promptInput.clearFocus();
        }
        isFocusedForInput = false;
        if (!isHovered) {
            mainHandler.removeCallbacks(fadeToIdleRunnable);
            mainHandler.postDelayed(fadeToIdleRunnable, 600L);
        }
        if (windowManager != null && params != null && rootContainer != null) {
            params.flags = BASE_FLAGS | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            try {
                windowManager.updateViewLayout(rootContainer, params);
            } catch (Exception ignored) {
            }
        }
    }

    private void submitTypedPrompt() {
        if (promptInput == null) {
            return;
        }
        String text = promptInput.getText().toString().trim();
        if (text.isEmpty()) {
            return;
        }
        promptInput.setText("");
        hideKeyboardAndUnfocus();
        MainActivity.submitPromptFromOverlay(text);
    }

    private FrameLayout buildMiniBubble() {
        final FrameLayout bubble = new FrameLayout(this);
        bubble.setAlpha(CARD_ALPHA_IDLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            bubble.setElevation(dp(8));
        }

        bubbleBackground = new GradientDrawable();
        bubbleBackground.setShape(GradientDrawable.OVAL);
        bubbleBackground.setColor(Color.parseColor("#B80B0C10"));
        bubbleBackground.setStroke(dp(1), Color.parseColor("#AAFFFFFF"));
        bubble.setBackground(bubbleBackground);

        TextView glyph = new TextView(this);
        glyph.setText("A");
        glyph.setTextColor(Color.WHITE);
        glyph.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        glyph.setTypeface(Typeface.DEFAULT_BOLD);
        glyph.setGravity(Gravity.CENTER);
        bubble.addView(glyph, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        bubble.setOnHoverListener(new View.OnHoverListener() {
            @Override
            public boolean onHover(View v, MotionEvent event) {
                int action = event.getAction();
                if (action == MotionEvent.ACTION_HOVER_ENTER) {
                    bubble.animate().alpha(CARD_ALPHA_ACTIVE).setDuration(150).start();
                } else if (action == MotionEvent.ACTION_HOVER_EXIT) {
                    bubble.animate().alpha(CARD_ALPHA_IDLE).setDuration(180).start();
                }
                return false;
            }
        });

        bubble.setOnTouchListener(new View.OnTouchListener() {
            private int startX;
            private int startY;
            private float touchStartX;
            private float touchStartY;
            private boolean dragged;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (params == null || windowManager == null) {
                    return false;
                }
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        bubble.animate().alpha(CARD_ALPHA_ACTIVE).setDuration(120).start();
                        startX = params.x;
                        startY = params.y;
                        touchStartX = event.getRawX();
                        touchStartY = event.getRawY();
                        dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - touchStartX;
                        float dy = event.getRawY() - touchStartY;
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) {
                            dragged = true;
                        }
                        if (dragged) {
                            readScreenSize();
                            int size = dp(48);
                            params.x = clamp(startX + Math.round(dx), dp(6), Math.max(dp(6), screenWidth - size - dp(6)));
                            params.y = clamp(startY + Math.round(dy), dp(24), Math.max(dp(24), screenHeight - size - dp(24)));
                            lastBubbleX = params.x;
                            lastBubbleY = params.y;
                            try {
                                windowManager.updateViewLayout(rootContainer, params);
                            } catch (Exception ignored) {
                            }
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        bubble.animate().alpha(CARD_ALPHA_IDLE).setDuration(220).start();
                        if (!dragged) {
                            setCollapsed(false);
                        } else {
                            readScreenSize();
                            int size = dp(48);
                            int centerX = params.x + (size / 2);
                            if (centerX < screenWidth / 2) {
                                params.x = dp(10);
                            } else {
                                params.x = Math.max(dp(10), screenWidth - size - dp(10));
                            }
                            lastBubbleX = params.x;
                            try {
                                windowManager.updateViewLayout(rootContainer, params);
                            } catch (Exception ignored) {
                            }
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });

        return bubble;
    }

    private TextView makeIconButton(String symbol) {
        TextView btn = new TextView(this);
        btn.setText(symbol);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btn.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(Color.parseColor("#22FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        btn.setBackground(bg);
        return btn;
    }

    private void attachOverlayWindow() {
        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        int cardWidth = getCompactCardWidth();
        params = new WindowManager.LayoutParams(
                cardWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                BASE_FLAGS | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT
        );
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = Math.max(dp(8), (screenWidth - cardWidth) / 2);
        params.y = lastExpandedY;

        try {
            windowManager.addView(rootContainer, params);
        } catch (Exception ignored) {
            stopSelf();
        }
    }

    private void setCollapsed(boolean collapse) {
        if (windowManager == null || params == null || rootContainer == null) {
            return;
        }
        isCollapsed = collapse;
        readScreenSize();
        if (collapse) {
            hideKeyboardAndUnfocus();
            expandedCard.setVisibility(View.GONE);
            miniBubble.setVisibility(View.VISIBLE);
            int size = dp(48);
            params.width = size;
            params.height = size;
            params.x = clamp(lastBubbleX, dp(10), Math.max(dp(10), screenWidth - size - dp(10)));
            params.y = clamp(lastBubbleY, dp(24), Math.max(dp(24), screenHeight - size - dp(24)));
        } else {
            miniBubble.setVisibility(View.GONE);
            expandedCard.setVisibility(View.VISIBLE);
            int cardWidth = getCompactCardWidth();
            params.width = cardWidth;
            params.height = WindowManager.LayoutParams.WRAP_CONTENT;
            int defaultX = Math.max(dp(8), (screenWidth - cardWidth) / 2);
            int maxX = Math.max(dp(8), screenWidth - cardWidth - dp(8));
            params.x = lastExpandedX >= 0 ? clamp(lastExpandedX, dp(8), maxX) : defaultX;
            params.y = clamp(lastExpandedY, dp(24), Math.max(dp(24), screenHeight - dp(180)));
            setCardEngaged(false);
        }
        try {
            windowManager.updateViewLayout(rootContainer, params);
        } catch (Exception ignored) {
        }
    }

    private void applyLatestContent() {
        boolean ru = isRu();
        String prompt = MainActivity.latestPrompt;
        String answer = MainActivity.latestAnswer;
        String model = MainActivity.latestModel;
        boolean sending = MainActivity.latestSending;

        if (youLabel != null) {
            youLabel.setText(ru ? "Вы" : "You");
        }
        if (aiLabel != null) {
            aiLabel.setText("Aether");
        }
        if (promptInput != null) {
            promptInput.setHint(ru ? "Спросить Aether..." : "Ask Aether...");
        }
        if (notesBtn != null) {
            notesBtn.setContentDescription(ru ? "Отправить в Заметки" : "Send to Notes");
        }
        if (collapseBtn != null) {
            collapseBtn.setContentDescription(ru ? "Свернуть в значок" : "Collapse to bubble");
        }
        if (openBtn != null) {
            openBtn.setContentDescription(ru ? "Открыть Aether" : "Open Aether");
        }
        if (closeBtn != null) {
            closeBtn.setContentDescription(ru ? "Закрыть панель" : "Close overlay");
        }
        if (sendBtn != null) {
            sendBtn.setContentDescription(ru ? "Отправить" : "Send");
            sendBtn.setAlpha(sending ? 0.45f : 1.0f);
        }

        if (modelView != null) {
            if (model != null && !model.trim().isEmpty()) {
                modelView.setText(model.trim());
            } else {
                modelView.setText("v0.4.500");
            }
        }
        if (statusDot != null) {
            statusDot.setVisibility(sending ? View.VISIBLE : View.GONE);
        }
        if (bubbleBackground != null) {
            bubbleBackground.setStroke(dp(sending ? 2 : 1), Color.parseColor(sending ? "#FFFFFFFF" : "#AAFFFFFF"));
        }
        String youPrefix = ru ? "Вы: " : "You: ";
        String promptText = (prompt != null && !prompt.trim().isEmpty())
                ? prompt.trim()
                : (ru ? "Спросите что угодно" : "Ask anything");
        String answerText = sending
                ? (ru ? "Думаю..." : "Thinking...")
                : ((answer != null && !answer.trim().isEmpty())
                        ? answer.trim()
                        : (ru ? "Привет, чем помочь?" : "Hi, how can I help you?"));
        if (idlePromptView != null) {
            idlePromptView.setText(youPrefix + promptText);
        }
        if (idleAnswerView != null) {
            idleAnswerView.setText("Aether: " + answerText);
        }
        if (promptView != null) {
            promptView.setText(promptText);
        }
        if (answerView != null) {
            answerView.setText(answerText);
        }
    }

    private void openMainApp() {
        hideKeyboardAndUnfocus();
        Intent launch = new Intent(this, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(launch);
        stopSelf();
    }

    private static int clamp(int val, int min, int max) {
        if (val < min) return min;
        if (val > max) return max;
        return val;
    }
}
