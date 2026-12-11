// Sample data for local development. Runs only when SEED_DEMO=true (server.js
// turns it on automatically for the in-memory database) and only if the
// database has no campgrounds yet, so it never touches real data.
const crypto = require("crypto");
const Campground = require("./models/campground");
const Comment = require("./models/comment");
const Review = require("./models/review");
const User = require("./models/user");

const photo = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1600&q=80`;

const CAMPGROUNDS = [
    {
        name: "Cloud's Rest",
        price: "24",
        image: photo("1504280390367-361c6d9f38f4"),
        address: "Tioga Pass Rd, Yosemite, CA",
        description:
            "A granite ridge campsite above the tree line with sweeping views of Half Dome. Sites are first come, first served, so arrive early and bring layers: it gets cold once the sun drops behind the ridge.",
    },
    {
        name: "Desert Mesa",
        price: "18",
        image: photo("1523987355523-c7b5b0dd90a7"),
        address: "Mesa Top Loop, Moab, UT",
        description:
            "Red rock, wide skies and some of the darkest nights in the West. Bring plenty of water; there is no hookup here, just a vault toilet and a view that goes on forever.",
    },
    {
        name: "Canyon Floor",
        price: "21.50",
        image: photo("1537905569824-f89f14cceb68"),
        address: "River Trail, Sedona, AZ",
        description:
            "Shaded sites beside a cool creek at the bottom of the canyon. A good base for day hikes, with a swimming hole a short walk upstream.",
    },
    {
        name: "Lakeside Pines",
        price: "32",
        image: photo("1478131143081-80f7f84ca84d"),
        address: "N Shore Dr, Lake Tahoe, NV",
        description:
            "Tall pines, a sandy beach and sunsets over the water. Kayak rentals are available at the camp store in summer.",
    },
    {
        name: "Starlight Meadow",
        price: "15",
        image: photo("1532339142463-fd0a8979791a"),
        address: "Forest Rd 42, Bend, OR",
        description:
            "An open alpine meadow that is perfect for stargazing. Wildflowers peak in July; mosquitoes peak in July too, so pack repellent.",
    },
    {
        name: "Fireside Hollow",
        price: "27",
        image: photo("1510312305653-8ed496efae75"),
        address: "Hollow Creek Ln, Asheville, NC",
        description:
            "Wooded, private sites with stone fire rings and level tent pads. Firewood is sold at the gate, and the Blue Ridge Parkway is ten minutes away.",
    },
    {
        name: "Ridgeview Overlook",
        price: "29",
        image: photo("1487730116645-74489c95b41b"),
        address: "Skyline Dr, Shenandoah, VA",
        description:
            "Mountain views from almost every site, with an easy trail to a sunrise overlook. Bear boxes provided; please use them.",
    },
    {
        name: "Evergreen Basin",
        price: "22",
        image: photo("1504851149312-7a075b496cc7"),
        address: "Basin Rd, Olympic NP, WA",
        description:
            "Moss, ferns and towering firs in a quiet glacial basin. Expect rain any month of the year and a lot of green.",
    },
];

const REVIEWS = [
    [5, "Woke up above the clouds. Worth the drive."],
    [4, "Beautiful and quiet. Gets very cold at night."],
    [5, "One of the best sites I've stayed at."],
    [3, "Nice spot but the sites are close together."],
];

function randomPassword() {
    return crypto.randomBytes(9).toString("base64url");
}

module.exports = async function seed() {
    if ((await Campground.estimatedDocumentCount()) > 0) return;

    const demoPassword = randomPassword();
    const demo = await User.register(
        new User({ username: "demo", firstName: "Demo", lastName: "Camper", email: "demo@example.com" }),
        demoPassword
    );
    const ranger = await User.register(
        new User({ username: "ranger_rick", firstName: "Rick", lastName: "Ranger", email: "ranger@example.com" }),
        randomPassword()
    );

    for (const [i, data] of CAMPGROUNDS.entries()) {
        const author = i % 2 === 0 ? demo : ranger;
        const reviewer = author === demo ? ranger : demo;
        const campground = await Campground.create({
            ...data,
            contactNumber: `(555) 01${i}-23${i}4`,
            contactEmail: `hello@${data.name.toLowerCase().replace(/[^a-z]+/g, "")}.example.com`,
            author: { id: author._id, username: author.username },
            createdAt: new Date(Date.now() - (i + 1) * 3 * 86400000),
        });
        if (i % 3 !== 2) {
            const [rating, text] = REVIEWS[i % REVIEWS.length];
            const review = await Review.create({
                rating,
                text,
                author: { id: reviewer._id, username: reviewer.username },
                campground: campground._id,
            });
            const comment = await Comment.create({
                text: "Is there drinking water on site?",
                author: { id: reviewer._id, username: reviewer.username },
            });
            campground.reviews.push(review);
            campground.comments.push(comment);
            campground.rating = rating;
            await campground.save();
        }
    }

    console.log(`Seeded ${CAMPGROUNDS.length} sample campgrounds.`);
    console.log(`Demo login for this run -> username: demo  password: ${demoPassword}`);
};
