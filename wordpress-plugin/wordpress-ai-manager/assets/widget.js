(function () {
  "use strict";

  function addMessage(container, text, type) {
    var message = document.createElement("div");
    message.className = "wpai-widget-message wpai-widget-" + type;
    message.textContent = text;
    container.appendChild(message);
    container.scrollTop = container.scrollHeight;
    return message;
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll(".wpai-widget").forEach(function (widget) {
      var form = widget.querySelector(".wpai-widget-form");
      var input = form.querySelector('input[name="message"]');
      var button = form.querySelector("button");
      var messages = widget.querySelector(".wpai-widget-messages");

      form.addEventListener("submit", async function (event) {
        event.preventDefault();
        var message = input.value.trim();
        if (!message) return;

        if (!window.WPAI_WIDGET_CONFIG || !WPAI_WIDGET_CONFIG.endpoint) {
          addMessage(messages, "سرویس چت هنوز توسط مدیر سایت تنظیم نشده است.", "assistant");
          return;
        }

        addMessage(messages, message, "user");
        input.value = "";
        button.disabled = true;
        button.textContent = "…";
        var waiting = addMessage(messages, "در حال آماده‌سازی پاسخ...", "assistant");

        try {
          var response = await fetch(WPAI_WIDGET_CONFIG.endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: message })
          });
          var data = await response.json().catch(function () { return {}; });
          waiting.remove();
          if (!response.ok) {
            throw new Error(data.error || "ارتباط با دستیار برقرار نشد.");
          }
          addMessage(messages, data.answer || "پاسخی دریافت نشد.", "assistant");
        } catch (error) {
          waiting.remove();
          addMessage(messages, error.message || "خطا در ارتباط با سرویس.", "assistant");
        } finally {
          button.disabled = false;
          button.textContent = "ارسال";
          input.focus();
        }
      });
    });
  });
})();
