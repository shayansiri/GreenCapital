# When can a worker stop

I tested a shutdown timer with a background job that took 22 seconds

The launcher tried to force the worker to stop after 20 seconds

The test caught the forced stop before it reached the worker

![A synthetic job runs two seconds past the shutdown timer](preview.png)

## Try it

Download this folder and open the [demo file](index.html) in your browser

Move the slider from 19 seconds to 22 seconds

At 20 seconds the timing alone cannot tell you which event happened first

## What I checked

I ran two versions of a Node launcher with eight simulated workers each

Both versions requested a forced stop before the simulated write finished

The browser demo rounds the timing to whole seconds and runs entirely offline

[See the phone layout](mobile.png)
