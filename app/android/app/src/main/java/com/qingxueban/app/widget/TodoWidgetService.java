package com.qingxueban.app.widget;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import com.qingxueban.app.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class TodoWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TodoRemoteViewsFactory(this.getApplicationContext());
    }

    private static final class TodoItem {
        String id;
        String title;
        String subjectName;
        String subjectColor;
        int estimatedMinutes;
        boolean completed;
    }

    private static final class TodoRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private volatile List<TodoItem> items = Collections.emptyList();
        private volatile boolean isDark = false;

        TodoRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            reload();
        }

        @Override
        public void onDataSetChanged() {
            reload();
        }

        private void reload() {
            JSONObject snap = WidgetStorage.getSnapshot(context);
            if (!WidgetStorage.isSnapshotForToday(snap)) {
                items = Collections.emptyList();
                return;
            }
            boolean nextDark = snap.optBoolean("isDark", false);
            List<TodoItem> nextItems = new ArrayList<>();
            JSONArray arr = snap.optJSONArray("tasks");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null) continue;
                    TodoItem it = new TodoItem();
                    it.id = o.optString("id", "");
                    it.title = o.optString("title", "未命名任务");
                    it.subjectName = o.optString("subjectName", "其他");
                    String rawColor = o.optString("subjectColor", "#2563EB");
                    it.subjectColor = rawColor.isEmpty() ? "#2563EB" : rawColor;
                    it.estimatedMinutes = o.optInt("estimatedMinutes", 25);
                    it.completed = o.optBoolean("completed", false);
                    nextItems.add(it);
                }
            }
            isDark = nextDark;
            items = Collections.unmodifiableList(nextItems);
        }

        @Override
        public void onDestroy() {
            items = Collections.emptyList();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            List<TodoItem> snapshot = items;
            if (position < 0 || position >= snapshot.size()) return null;
            TodoItem it = snapshot.get(position);
            boolean dark = isDark;
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_todo_item);

            rv.setTextViewText(R.id.item_title, it.title);
            rv.setTextViewText(R.id.item_meta, it.subjectName + " · " + it.estimatedMinutes + " 分钟");

            int parsedColor;
            try {
                parsedColor = Color.parseColor(it.subjectColor);
            } catch (Exception e) {
                parsedColor = Color.parseColor("#2563EB");
            }
            rv.setInt(R.id.item_bar, "setBackgroundColor", it.completed ? Color.parseColor("#94A3B8") : parsedColor);
            rv.setImageViewResource(
                R.id.item_check,
                it.completed ? R.drawable.widget_check_on : R.drawable.widget_check_off
            );

            if (it.completed) {
                rv.setInt(R.id.item_title, "setPaintFlags", Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG);
                rv.setTextColor(R.id.item_title, dark ? Color.parseColor("#64748B") : Color.parseColor("#94A3B8"));
                rv.setTextColor(R.id.item_meta, dark ? Color.parseColor("#475569") : Color.parseColor("#94A3B8"));
            } else {
                rv.setInt(R.id.item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG);
                rv.setTextColor(R.id.item_title, dark ? Color.parseColor("#F1F5F9") : Color.parseColor("#0F172A"));
                rv.setTextColor(R.id.item_meta, dark ? Color.parseColor("#94A3B8") : Color.parseColor("#64748B"));
            }

            Intent fillIntent = new Intent();
            fillIntent.putExtra(TodoListWidgetProvider.EXTRA_TASK_ID, it.id);
            rv.setOnClickFillInIntent(R.id.item_root, fillIntent);
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
