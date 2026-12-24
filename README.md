# CGPA Explorer (2022-2026)

This is a both a web and terminal application which I created for purely educational purposes to explore the CGPA and other details of the students of my batch (2022-2026) at Galgotias University.

The application is built purely using Claude and Gemini. So, I don't know how things are working under the hood.

I might have to rewrite the entire codebase in the future to make it more efficient and optimized. But for now, this is what I have.

## Texual

> Textual has enabled an ecosystem of applications and tools for developers and non-developers alike.

You can run the same application in the terminal using the `texual` library. The application is built using `textual` and `rich` libraries.

1. Install the required dependencies using pip:

```bash
uv pip install -r textual/requirements.txt
```

2. Run the application using the following command:

```bash
uv run main.py
```

## [Web](https://rtk-rnjn.github.io/gu_2026_passout/)

Just run the `index.html` file in your browser to explore the web version of the application, basically saying "Hey, this is my textual application, but in the web".

Since the application is vibe coded, it should look like one. So I have integrated `swarm-cursor`. Invoke using `Ctrl + Alt + S` to enable the swarm cursor, or you can click on top right corner of the screen to enable it.

## Screenshots

![Texual](media/demo-image.png)

![Web](media/demo-web.gif)
