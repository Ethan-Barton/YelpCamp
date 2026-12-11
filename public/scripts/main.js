// Small progressive enhancements. Everything works without this file.
(function () {
    // Ask before destructive actions: <form data-confirm="Delete this?">
    document.querySelectorAll("form[data-confirm]").forEach(function (form) {
        form.addEventListener("submit", function (event) {
            if (!window.confirm(form.dataset.confirm)) event.preventDefault();
        });
    });

    // Solid navbar once you scroll past the landing hero.
    var heroNav = document.querySelector(".yc-nav--hero");
    if (heroNav) {
        var onScroll = function () {
            heroNav.classList.toggle("is-scrolled", window.scrollY > 40);
        };
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
    }

    // Success messages fade out on their own.
    document.querySelectorAll(".yc-flash .alert-success").forEach(function (el) {
        setTimeout(function () {
            if (window.bootstrap) window.bootstrap.Alert.getOrCreateInstance(el).close();
        }, 5000);
    });

    // Star picker label.
    var LABELS = { 1: "Terrible", 2: "Not good", 3: "Average", 4: "Very good", 5: "Amazing" };
    document.querySelectorAll(".star-input").forEach(function (fieldset) {
        var hint = fieldset.querySelector("[data-star-hint]");
        var update = function () {
            var checked = fieldset.querySelector("input:checked");
            if (hint) hint.textContent = checked ? LABELS[checked.value] : "Tap a star to rate";
        };
        fieldset.addEventListener("change", update);
        update();
    });

    // Live image preview for the campground form.
    var preview = document.querySelector("[data-image-preview]");
    if (preview) {
        var img = preview.querySelector("img");
        var show = function (src) {
            if (src) {
                img.src = src;
                preview.hidden = false;
            }
        };
        var fileInput = document.querySelector("[data-image-file]");
        var urlInput = document.querySelector("[data-image-url]");
        if (fileInput) {
            fileInput.addEventListener("change", function () {
                if (fileInput.files && fileInput.files[0]) show(URL.createObjectURL(fileInput.files[0]));
            });
        }
        if (urlInput) {
            urlInput.addEventListener("input", function () {
                if (/^https?:\/\/\S+$/.test(urlInput.value.trim())) show(urlInput.value.trim());
            });
        }
    }
})();
